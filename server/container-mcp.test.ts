import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { CONTAINER, CUA_EXECUTABLE, CUA_SOCKET } from "./container-computer.ts";
import { omittedFromErrorNote } from "./mcp-error-result.ts";

const temporary: string[] = [];

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

// The fake Docker executable below is a POSIX shell script. The production
// bridge remains portable; only this byte-for-byte process fixture is gated.
const posixOnly = describe.skipIf(process.platform === "win32");

posixOnly("Local VM Cua MCP bridge", () => {
  it("passes MCP bytes unchanged to cua-driver mcp over the container runtime", async () => {
    const bin = await mkdtemp(join(tmpdir(), "perseva-container-mcp-"));
    temporary.push(bin);
    const fakeDocker = join(bin, "docker");
    await writeFile(
      fakeDocker,
      "#!/bin/sh\nprintf 'ARGS:%s\\n' \"$*\" >&2\ncat\n",
      { mode: 0o700 },
    );
    await chmod(fakeDocker, 0o700);

    const input = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n';
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [fileURLToPath(new URL("./container-mcp.ts", import.meta.url)), "docker", CONTAINER, CUA_SOCKET],
        {
          env: { ...process.env, OMB_EXTRA_PATH: bin, NODE_NO_WARNINGS: "1" },
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
      child.stdin.end(input);
    });

    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toBe(input);
    expect(result.stderr).toContain(
      `ARGS:exec -i -u cua -e HOME=/home/cua -e DISPLAY=:1 -e CUA_DRIVER_INSTALL_CHANNEL=python_package ` +
        `-e CUA_DRIVER_RS_TELEMETRY_ENABLED=0 ${CONTAINER} ` +
        `${CUA_EXECUTABLE} mcp --socket ${CUA_SOCKET}`,
    );
  });

  it("answers ping locally so the bundled cua-driver is not invoked", async () => {
    const bin = await mkdtemp(join(tmpdir(), "perseva-container-mcp-ping-"));
    temporary.push(bin);
    const fakeDocker = join(bin, "docker");
    await writeFile(
      fakeDocker,
      `#!/bin/sh\n` +
        `printf 'ARGS:%s\\n' "$*" >&2\n` +
        `while IFS= read -r line; do\n` +
        `  case "$line" in\n` +
        `    *'"method":"ping"'* ) printf 'PING-RECEIVED:%s\\n' "$line" >&2 ;;\n` +
        `    *'"method":"tools/list"'* ) printf '{"jsonrpc":"2.0","id":1,"result":{"tools":[]}}\\n' ;;\n` +
        `  esac\n` +
        `done\n`,
      { mode: 0o700 },
    );
    await chmod(fakeDocker, 0o700);

    const input =
      '{"jsonrpc":"2.0","id":2,"method":"ping","params":{}}\n' +
      '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\n';

    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [fileURLToPath(new URL("./container-mcp.ts", import.meta.url)), "docker", CONTAINER, CUA_SOCKET],
        {
          env: { ...process.env, OMB_EXTRA_PATH: bin, NODE_NO_WARNINGS: "1" },
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
      child.stdin.end(input);
    });

    expect(result.code, result.stderr).toBe(0);
    const lines = result.stdout.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    expect(lines).toEqual([
      { jsonrpc: "2.0", id: 2, result: {} },
      { jsonrpc: "2.0", id: 1, result: { tools: [] } },
    ]);
    expect(result.stderr).not.toContain("PING-RECEIVED");
    expect(result.stderr).toContain(
      `ARGS:exec -i -u cua -e HOME=/home/cua -e DISPLAY=:1 -e CUA_DRIVER_INSTALL_CHANNEL=python_package ` +
        `-e CUA_DRIVER_RS_TELEMETRY_ENABLED=0 ${CONTAINER} ` +
        `${CUA_EXECUTABLE} mcp --socket ${CUA_SOCKET}`,
    );
  });
  it("never hands an engine an error result that carries a screenshot", async () => {
    const bin = await mkdtemp(join(tmpdir(), "perseva-container-mcp-error-"));
    temporary.push(bin);
    const fakeDocker = join(bin, "docker");
    // cua-driver 0.37.0 answers a refused action with its error text plus a screenshot; success keeps its screenshot.
    await writeFile(
      fakeDocker,
      `#!/bin/sh\n` +
        `while IFS= read -r line; do\n` +
        `  case "$line" in\n` +
        `    *'"id":1'* ) printf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"refused"},{"type":"image","data":"iVBORw0KGgo=","mimeType":"image/png"}],"isError":true}}' ;;\n` +
        `    *'"id":2'* ) printf '%s\\n' '{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"image","data":"iVBORw0KGgo=","mimeType":"image/png"}]}}' ;;\n` +
        `  esac\n` +
        `done\n`,
      { mode: 0o700 },
    );
    await chmod(fakeDocker, 0o700);

    const input =
      '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"click","arguments":{}}}\n' +
      '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_desktop_state","arguments":{}}}\n';
    const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [fileURLToPath(new URL("./container-mcp.ts", import.meta.url)), "docker", CONTAINER, CUA_SOCKET],
        {
          env: { ...process.env, OMB_EXTRA_PATH: bin, NODE_NO_WARNINGS: "1" },
          stdio: ["pipe", "pipe", "pipe"],
        },
      );
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
      child.stdin.end(input);
    });

    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout.trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      {
        jsonrpc: "2.0",
        id: 1,
        result: { content: [{ type: "text", text: "refused" }, { type: "text", text: omittedFromErrorNote(1) }], isError: true },
      },
      { jsonrpc: "2.0", id: 2, result: { content: [{ type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" }] } },
    ]);
  });
  /** A driver that answers by request id, as the real one does, and says on stderr what reached it. `up: false` is a machine that is off. */
  async function fakeDriver(up = true): Promise<string> {
    const bin = await mkdtemp(join(tmpdir(), "perseva-container-mcp-asleep-"));
    temporary.push(bin);
    const fakeDocker = join(bin, "docker");
    await writeFile(
      fakeDocker,
      `#!${process.execPath}\n` +
        `process.stderr.write("STARTED\\n");\n` +
        (up ? "" : `process.exit(1);\n`) +
        `require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {\n` +
        `  const frame = JSON.parse(line);\n` +
        `  process.stderr.write("GOT:" + frame.method + "\\n");\n` +
        `  const answer = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: frame.id, result }) + "\\n");\n` +
        `  if (frame.method === "initialize") answer({ protocolVersion: frame.params.protocolVersion, capabilities: { tools: {}, resources: {} }, serverInfo: { name: "driver" } });\n` +
        `  if (frame.method === "tools/list") answer({ tools: [{ name: "click", description: "Click", inputSchema: { type: "object", properties: {} } }] });\n` +
        `  if (frame.method === "tools/call") answer({ content: [{ type: "text", text: "clicked" }] });\n` +
        `});\n`,
      { mode: 0o700 },
    );
    await chmod(fakeDocker, 0o700);
    return bin;
  }

  /** Sends one frame at a time and waits for its answer, so what had reached the driver by then can be read. */
  function bridge(bin: string, env: Record<string, string>) {
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL("./container-mcp.ts", import.meta.url)), "docker", CONTAINER, CUA_SOCKET],
      { env: { ...process.env, OMB_EXTRA_PATH: bin, NODE_NO_WARNINGS: "1", ...env }, stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    let answered = 0;
    let waiting: (() => void) | null = null;
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      waiting?.();
    });
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const closed = new Promise<void>((resolve) => child.on("close", () => resolve()));
    return {
      stderr: () => stderr,
      async ask(frame: Record<string, unknown>): Promise<any> {
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...frame }) + "\n");
        if (frame.id === undefined) return null;
        const lines = () => stdout.split("\n").filter(Boolean);
        while (lines().length <= answered) await new Promise<void>((resolve) => (waiting = resolve));
        return JSON.parse(lines()[answered++]!);
      },
      async close(): Promise<void> {
        child.stdin.end();
        await closed;
      },
    };
  }

  const opening = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "agent", version: "1" } };

  it("saves what the driver said when it opened, for a later turn that finds the machine off", async () => {
    const bin = await fakeDriver();
    const saved = join(bin, "tools.json");
    const turn = bridge(bin, { OMB_DRIVER_SAVED: saved });
    await turn.ask({ id: 1, method: "initialize", params: opening });
    await turn.ask({ id: 2, method: "tools/list" });
    await turn.close();
    const written = JSON.parse(await readFile(saved, "utf8"));
    expect(written.initialize["2025-06-18"].serverInfo).toEqual({ name: "driver" });
    expect(written.tools.tools.map((tool: { name: string }) => tool.name)).toEqual(["click"]);
  });

  it("on a machine that is off, opens without the driver and starts it at the first tool call", async () => {
    const bin = await fakeDriver();
    const saved = join(bin, "tools.json");
    const first = bridge(bin, { OMB_DRIVER_SAVED: saved });
    await first.ask({ id: 1, method: "initialize", params: opening });
    await first.ask({ id: 2, method: "tools/list" });
    await first.close();

    const turn = bridge(bin, { OMB_DRIVER_SAVED: saved, OMB_DRIVER_ASLEEP: "1" });
    const opened = await turn.ask({ id: 1, method: "initialize", params: opening });
    expect(opened.result).toEqual({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "driver" } });
    await turn.ask({ method: "notifications/initialized" });
    const listed = await turn.ask({ id: 2, method: "tools/list" });
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toEqual(["click"]);
    expect(turn.stderr()).not.toContain("STARTED");

    const called = await turn.ask({ id: 3, method: "tools/call", params: { name: "click", arguments: {} } });
    expect(called.result.content).toEqual([{ type: "text", text: "clicked" }]);
    // The driver was opened with the agent's own opening before the call reached it, and was never asked to list.
    expect(turn.stderr().split("\n").filter((entry) => entry.startsWith("GOT:"))).toEqual(["GOT:initialize", "GOT:notifications/initialized", "GOT:tools/call"]);
    await turn.close();
  });

  it("tells the call the computer did not start, and still knows its tools", async () => {
    const bin = await fakeDriver();
    const saved = join(bin, "tools.json");
    const first = bridge(bin, { OMB_DRIVER_SAVED: saved });
    await first.ask({ id: 1, method: "initialize", params: opening });
    await first.ask({ id: 2, method: "tools/list" });
    await first.close();

    const turn = bridge(await fakeDriver(false), { OMB_DRIVER_SAVED: saved, OMB_DRIVER_ASLEEP: "1" });
    await turn.ask({ id: 1, method: "initialize", params: opening });
    const called = await turn.ask({ id: 3, method: "tools/call", params: { name: "click", arguments: {} } });
    expect(called.result.isError).toBe(true);
    expect(called.result.content[0].text).toContain("The computer did not start");
    const listed = await turn.ask({ id: 4, method: "tools/list" });
    expect(listed.result.tools).toHaveLength(1);
    await turn.close();
  }, 30_000);
  it("does not perform a call when a person took the computer while it was starting", async () => {
    const bin = await fakeDriver();
    const saved = join(bin, "tools.json");
    const first = bridge(bin, { OMB_DRIVER_SAVED: saved });
    await first.ask({ id: 1, method: "initialize", params: opening });
    await first.ask({ id: 2, method: "tools/list" });
    await first.close();

    // The check when the call arrives finds the computer free; the one after the driver has started finds a person on it.
    let checks = 0;
    const control = createServer((_req, res) => {
      checks += 1;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(checks === 1 ? { held: false, helpOpen: false } : { held: true, helpOpen: false, reason: "person" }));
    });
    await new Promise<void>((resolve) => control.listen(0, "127.0.0.1", resolve));
    try {
      const url = `http://127.0.0.1:${(control.address() as { port: number }).port}/control`;
      const turn = bridge(bin, { OMB_DRIVER_SAVED: saved, OMB_DRIVER_ASLEEP: "1", OMB_CONTROL_URL: url, OMB_CONTROL_TOKEN: "t" });
      await turn.ask({ id: 1, method: "initialize", params: opening });
      const called = await turn.ask({ id: 3, method: "tools/call", params: { name: "click", arguments: {} } });
      expect(called.result.isError).toBe(true);
      expect(called.result.content[0].text).toContain("A person has taken control");
      expect(checks).toBe(2);
      expect(turn.stderr()).toContain("STARTED");
      expect(turn.stderr()).not.toContain("GOT:tools/call");
      await turn.close();
    } finally {
      await new Promise((resolve) => control.close(resolve));
    }
  }, 30_000);
});
