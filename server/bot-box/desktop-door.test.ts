import { mkdtempSync, rmSync } from "node:fs";
import { connect, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";

import { afterEach, describe, expect, it } from "vitest";

import { openBridge } from "./box-bridge.ts";
import { dialDoor } from "./desktop-dial.ts";
import { openDesktopDoor, type DesktopDoor, type DoorLaunch } from "./desktop-door.ts";

/** A stand-in bridge: answers each line it reads with the line and one value of its environment. */
const ECHO = "process.stdin.setEncoding('utf8'); let b=''; process.stdin.on('data', (c) => { b += c; let i; while ((i = b.indexOf('\\n')) >= 0) { process.stdout.write(process.env.WHO + ':' + b.slice(0, i) + '\\n'); b = b.slice(i + 1); } }); process.stdin.on('end', () => process.exit(0));";
const launch = (who: string): DoorLaunch => ({ command: process.execPath, args: ["-e", ECHO], env: { WHO: who } });

const skip = process.platform === "win32";
let dir: string, door: DesktopDoor | null = null, bridge: Server | null = null;
const sockets: Socket[] = [];

async function open(options: Partial<Parameters<typeof openDesktopDoor>[0]> = {}): Promise<DesktopDoor> {
  dir = mkdtempSync(join(tmpdir(), "door-"));
  door = await openDesktopDoor({ socketPath: join(dir, "d.sock"), ...options });
  return door;
}

function knock(first: string): Promise<{ socket: Socket; lines: string[]; closed: Promise<void> }> {
  return new Promise((resolve) => {
    const socket = connect(door!.socketPath);
    sockets.push(socket);
    const lines: string[] = [];
    let rest = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => { rest += chunk; const parts = rest.split("\n"); rest = parts.pop()!; lines.push(...parts); });
    socket.on("error", () => {});
    const closed = new Promise<void>((done) => socket.once("close", () => done()));
    socket.once("connect", () => { socket.write(first); resolve({ socket, lines, closed }); });
  });
}

const until = async (check: () => boolean, ms = 5_000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  bridge?.close();
  bridge = null;
  await door?.close();
  door = null;
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(skip)("the desktop door", () => {
  it("starts the bridge its ticket was written for and carries the connection to it", async () => {
    const opened = await open();
    const ticket = opened.admit(launch("explorer"));
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const visit = await knock(`${ticket}\nhello\n`);
    await until(() => visit.lines.length === 1);
    visit.socket.write("again\n");
    await until(() => visit.lines.length === 2);
    expect(visit.lines).toEqual(["explorer:hello", "explorer:again"]);
    expect(opened.stats()).toMatchObject({ tickets: 1, open: 1, served: 1, refused: 0 });
    visit.socket.end();
    await until(() => opened.stats().open === 0);
  });

  it("refuses a ticket it never wrote, a first line that is no ticket, and one that never ends", async () => {
    const opened = await open({ ticketTimeoutMs: 100 });
    opened.admit(launch("explorer"));
    const wrong = await knock(`${"x".repeat(43)}\n`);
    const shape = await knock("../../etc/passwd\n");
    const long = await knock("y".repeat(200));
    const silent = await knock("");
    await Promise.all([wrong.closed, shape.closed, long.closed, silent.closed]);
    expect(opened.stats()).toMatchObject({ open: 0, served: 0, refused: 4 });
  });

  it("writes one ticket per bridge: the same launch keeps its ticket, another gets another", async () => {
    const opened = await open();
    const first = opened.admit(launch("explorer"));
    expect(opened.admit(launch("explorer"))).toBe(first);
    const second = opened.admit(launch("scout"));
    expect(second).not.toBe(first);
    const [a, b] = [await knock(`${first}\none\n`), await knock(`${second}\none\n`)];
    await until(() => a.lines.length === 1 && b.lines.length === 1);
    expect([a.lines[0], b.lines[0]]).toEqual(["explorer:one", "scout:one"]);
  });

  it("caps the bridges open at once, per ticket and in all, and forgets the oldest ticket when full", async () => {
    const opened = await open({ maxPerTicket: 1, maxOpen: 2, maxTickets: 2 });
    const one = opened.admit(launch("one")), two = opened.admit(launch("two"));
    const held = await knock(`${one}\nhi\n`);
    await until(() => held.lines.length === 1);
    const sameAgain = await knock(`${one}\nhi\n`);
    await sameAgain.closed;
    const other = await knock(`${two}\nhi\n`);
    await until(() => other.lines.length === 1);
    const three = opened.admit(launch("three"));
    expect(opened.stats().tickets).toBe(2);
    const full = await knock(`${three}\nhi\n`);
    await full.closed;
    expect(opened.stats()).toMatchObject({ open: 2, served: 2, refused: 2 });
    held.socket.end();
    await until(() => opened.stats().open === 1);
    // `one` was the oldest ticket when `three` was written, so it is gone; `three` now has room.
    const gone = await knock(`${one}\nhi\n`);
    await gone.closed;
    const room = await knock(`${three}\nhi\n`);
    await until(() => room.lines.length === 1);
    expect(room.lines).toEqual(["three:hi"]);
  });

  it("ends the bridge when the visitor leaves, and the visit when the bridge ends", async () => {
    const pids: number[] = [];
    const opened = await open({ start: undefined });
    const ticket = opened.admit({ command: process.execPath, args: ["-e", "process.stdout.write(process.pid + '\\n'); setInterval(() => {}, 1000);"], env: {} });
    const visit = await knock(`${ticket}\n`);
    await until(() => visit.lines.length === 1);
    pids.push(Number(visit.lines[0]));
    visit.socket.destroy();
    await until(() => { try { process.kill(pids[0]!, 0); return false; } catch { return true; } });
    const quick = opened.admit({ command: process.execPath, args: ["-e", "process.stdout.write('bye\\n')"], env: {} });
    const short = await knock(`${quick}\n`);
    await short.closed;
    expect(short.lines).toEqual(["bye"]);
    expect(opened.stats().open).toBe(0);
  });

  it("is reached from a box the way the engine reaches it: a loopback port, the ticket, then plain stdio", async () => {
    const opened = await open();
    const ticket = opened.admit(launch("explorer"));
    bridge = await openBridge({ port: 0, socket: opened.socketPath });
    const port = (bridge.address() as { port: number }).port;
    const input = new PassThrough(), output = new PassThrough();
    let seen = "";
    output.on("data", (chunk: Buffer) => { seen += chunk.toString(); });
    const done = dialDoor({ port, ticket, input, output });
    input.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
    await until(() => seen.includes("\n"));
    expect(seen).toBe('explorer:{"jsonrpc":"2.0","id":1,"method":"ping"}\n');
    input.end();
    await done;
  });

  it("the pipe waits for the box's bridge to come up, and gives up when it never does", async () => {
    await expect(dialDoor({ port: 1, ticket: "t", input: new PassThrough(), output: new PassThrough(), waitMs: 120, retryMs: 20 })).rejects.toThrow();
  });
});
