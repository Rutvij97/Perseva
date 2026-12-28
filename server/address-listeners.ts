// Extra HTTP listeners on chosen addresses of this machine, beside the main one: the tailnet share and the Wi-Fi share.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";

import { IDLE_HTTP_SERVER } from "./due-timer.ts";

export type Handle = (req: IncomingMessage, res: ServerResponse) => Promise<unknown>;

export interface AddressListenersOptions {
  port: number;
  handle: Handle;
  /** WebSocket upgrades through the same handler. */
  attach(server: Server, handle: Handle): void;
  /** Security: a connection this refuses is dropped before a byte is read. `bound` is every address listened on now. */
  peerAllowed(socket: Socket, bound: readonly string[]): boolean;
  log(line: string): void;
}

const CLOSE_MS = 1_000;

export function createAddressListeners(options: AddressListenersOptions) {
  let listeners = new Map<string, Server>();
  const connections = new WeakMap<Server, Set<Socket>>();

  /** Node's closeAllConnections skips upgraded sockets and close() waits for them, so an open WebSocket would outlive the
   * share and hold up every later change. */
  const close = (server: Server) => {
    for (const socket of connections.get(server) ?? []) socket.destroy();
    return Promise.race([
      new Promise<void>((resolve) => server.close(() => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, CLOSE_MS).unref()),
    ]);
  };

  function open(address: string): Promise<Server> {
    const server = createServer(IDLE_HTTP_SERVER, options.handle);
    options.attach(server, options.handle);
    const held = new Set<Socket>();
    connections.set(server, held);
    server.on("connection", (socket) => {
      if (!options.peerAllowed(socket, [...listeners.keys()])) return void socket.destroy();
      held.add(socket);
      socket.once("close", () => held.delete(socket));
    });
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen({ port: options.port, host: address, ipv6Only: address.includes(":") }, () => {
        server.off("error", reject);
        server.on("error", (failure) => options.log(`${address} ${failure.message}`));
        resolve(server);
      });
    });
  }

  return {
    addresses: (): string[] => [...listeners.keys()],
    /** Listens on exactly `wanted`: closes the rest and opens what is new. Returns the addresses just opened and, for
     * each one that could not be, "address: why". */
    async set(wanted: readonly string[]): Promise<{ opened: string[]; failures: string[] }> {
      for (const [address, server] of listeners) {
        if (wanted.includes(address)) continue;
        listeners.delete(address);
        await close(server);
      }
      const opened: string[] = [];
      const failures: string[] = [];
      for (const address of wanted) {
        if (listeners.has(address)) continue;
        try {
          listeners.set(address, await open(address));
          opened.push(address);
        } catch (failure) {
          failures.push(`${address}: ${(failure as NodeJS.ErrnoException).code ?? (failure as Error).message}`);
        }
      }
      return { opened, failures };
    },
    async close(): Promise<void> {
      const open = [...listeners.values()];
      listeners = new Map();
      await Promise.all(open.map(close));
    },
  };
}
