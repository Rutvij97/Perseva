// How a boxed engine uses its bot's own desktop. The desktop is a container, and the bridge into it runs the container
// runtime, which a box must never hold (it would be the way out of the box). So the bridge runs out here, as the server's
// user, and the box only gets a door: a unix socket, bridged to a loopback port inside every box like the gates. A
// connection names a ticket on its first line; the server starts the one bridge that ticket was written for and carries
// the connection to its stdio. A ticket is worth exactly what the same command line was worth to an unboxed engine: that
// bot's desktop, behind the same who-is-driving check, and nothing else of the runtime.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";

export interface DoorLaunch { command: string; args: readonly string[]; env: Record<string, string> }

export interface DesktopDoor {
  readonly socketPath: string;
  /** The ticket for this launch; the same launch gets the same ticket while it is remembered. */
  admit(launch: DoorLaunch): string;
  stats(): { tickets: number; open: number; served: number; refused: number };
  close(): Promise<void>;
}

export interface DoorOptions {
  socketPath: string;
  /** Test seam: how a bridge is started. */
  start?: (launch: DoorLaunch) => ChildProcess;
  maxTickets?: number;
  maxOpen?: number;
  maxPerTicket?: number;
  ticketTimeoutMs?: number;
}

const TICKET = /^[A-Za-z0-9_-]{32,64}$/;
/** The longest first line read before the connection is refused. */
const MAX_TICKET_LINE = 96;

function startBridge(launch: DoorLaunch): ChildProcess {
  return spawn(launch.command, [...launch.args], { env: { ...process.env, ...launch.env }, stdio: ["pipe", "pipe", "ignore"] });
}

export async function openDesktopDoor(options: DoorOptions): Promise<DesktopDoor> {
  const { socketPath, start = startBridge, maxTickets = 512, maxOpen = 16, maxPerTicket = 2, ticketTimeoutMs = 5_000 } = options;
  /** Insertion order is age: a ticket used again moves to the end, the oldest goes when the door is full. */
  const tickets = new Map<string, { launch: DoorLaunch; fingerprint: string }>();
  const byFingerprint = new Map<string, string>();
  const open = new Map<Socket, { ticket: string; child: ChildProcess }>();
  let served = 0, refused = 0;

  const refuse = (socket: Socket) => { refused += 1; socket.destroy(); };
  const serve = (socket: Socket, ticket: string, rest: Buffer) => {
    const known = tickets.get(ticket);
    const sameTicket = [...open.values()].filter((entry) => entry.ticket === ticket).length;
    if (!known || open.size >= maxOpen || sameTicket >= maxPerTicket) return refuse(socket);
    tickets.delete(ticket);
    tickets.set(ticket, known);
    let child: ChildProcess;
    try { child = start(known.launch); } catch { return refuse(socket); }
    served += 1;
    open.set(socket, { ticket, child });
    const end = () => {
      if (!open.delete(socket)) return;
      socket.destroy();
      if (child.exitCode === null && child.signalCode === null) try { child.kill("SIGTERM"); } catch {}
    };
    child.once("error", end);
    child.once("exit", end);
    child.stdin?.on("error", end);
    socket.once("close", end);
    if (rest.length) child.stdin?.write(rest);
    socket.pipe(child.stdin!);
    child.stdout?.pipe(socket);
    socket.resume();
  };

  const server = createServer((socket) => {
    socket.on("error", () => {});
    let head = Buffer.alloc(0);
    const timer = setTimeout(() => refuse(socket), ticketTimeoutMs);
    const onData = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const newline = head.indexOf(0x0a);
      if (newline < 0) {
        if (head.length > MAX_TICKET_LINE) { clearTimeout(timer); refuse(socket); }
        return;
      }
      clearTimeout(timer);
      socket.off("data", onData);
      socket.pause();
      const line = head.subarray(0, newline).toString("latin1");
      if (!TICKET.test(line)) return refuse(socket);
      serve(socket, line, head.subarray(newline + 1));
    };
    socket.on("data", onData);
    socket.once("close", () => clearTimeout(timer));
  });
  rmSync(socketPath, { force: true });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => { server.off("error", reject); resolve(); });
  });

  return {
    socketPath,
    admit(launch) {
      const fingerprint = createHash("sha256").update(JSON.stringify([launch.command, launch.args, Object.entries(launch.env).sort(([a], [b]) => (a < b ? -1 : 1))])).digest("hex");
      const known = byFingerprint.get(fingerprint);
      if (known && tickets.has(known)) return known;
      const ticket = randomBytes(32).toString("base64url");
      tickets.set(ticket, { launch: { command: launch.command, args: [...launch.args], env: { ...launch.env } }, fingerprint });
      byFingerprint.set(fingerprint, ticket);
      while (tickets.size > maxTickets) {
        const [oldest, entry] = tickets.entries().next().value!;
        tickets.delete(oldest);
        if (byFingerprint.get(entry.fingerprint) === oldest) byFingerprint.delete(entry.fingerprint);
      }
      return ticket;
    },
    stats: () => ({ tickets: tickets.size, open: open.size, served, refused }),
    async close() {
      for (const [socket, { child }] of open) {
        open.delete(socket);
        socket.destroy();
        try { child.kill("SIGTERM"); } catch {}
      }
      tickets.clear();
      byFingerprint.clear();
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(socketPath, { force: true });
    },
  };
}
