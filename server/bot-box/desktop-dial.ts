// Runs inside a bot box as the engine's "computer" MCP server: dials the desktop door (desktop-door.ts) on the box's own
// loopback, names its ticket, and from then on is only a pipe between the engine's stdio and the bridge the server runs.
//   OMB_DESKTOP_DOOR=<ticket> node desktop-dial.js <port>
// The ticket rides in the environment, not argv, which `ps` shows for the process's whole life.
import { connect, type Socket } from "node:net";
import type { Readable, Writable } from "node:stream";

export interface DialOptions {
  port: number;
  ticket: string;
  input: Readable;
  output: Writable;
  /** How long to keep trying while the box's bridge to the door is not listening yet. */
  waitMs?: number;
  retryMs?: number;
}

/** Resolves when the door closes the connection (the bridge ended); rejects when the door never answered. */
export function dialDoor(options: DialOptions): Promise<void> {
  const { port, ticket, input, output, waitMs = 5_000, retryMs = 50 } = options;
  const deadline = Date.now() + waitMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket: Socket = connect({ host: "127.0.0.1", port });
      let connected = false;
      socket.once("connect", () => {
        connected = true;
        socket.write(`${ticket}\n`);
        input.pipe(socket);
        socket.pipe(output, { end: false });
      });
      socket.once("error", (error) => {
        if (connected) return;
        socket.destroy();
        if (Date.now() >= deadline) return reject(error);
        setTimeout(attempt, retryMs);
      });
      socket.once("close", () => { if (connected) resolve(); });
    };
    attempt();
  });
}

if (process.argv[1] && /desktop-dial\.[jt]s$/.test(process.argv[1])) {
  const port = Number(process.argv[2]);
  const ticket = process.env.OMB_DESKTOP_DOOR ?? "";
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !ticket) {
    process.stderr.write("desktop-dial: needs a port and OMB_DESKTOP_DOOR\n");
    process.exit(2);
  }
  dialDoor({ port, ticket, input: process.stdin, output: process.stdout }).then(
    () => process.exit(0),
    (error) => {
      process.stderr.write(`The bot's desktop did not answer: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(1);
    },
  );
}
