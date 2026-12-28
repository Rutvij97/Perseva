// This server on the home or office network, switched on from the desktop app so a phone on the same Wi-Fi can pair
// with it. It listens on each private address of this machine, beside the main loopback listener, and follows them as
// the network changes. A headless server opens the same door for its whole life with `serve --lan` (lan-address.ts).
import type { Server } from "node:http";

import { createAddressListeners, type Handle } from "./address-listeners.ts";
import { privateConnection, reachableAddresses } from "./lan-address.ts";

export interface LanShareState {
  on: boolean;
  /** The address a phone opens; null while nothing listens. */
  url: string | null;
  listening: string[];
  error: string | null;
}

export interface LanShareOptions {
  port: number;
  handle: Handle;
  /** WebSocket upgrades through the same handler. */
  attach: (server: Server, handle: Handle) => void;
  log?: (line: string) => void;
  addresses?: () => string[];
}

const FOLLOW_MS = 15_000;

export function createLanShare(options: LanShareOptions) {
  const log = options.log ?? (() => {});
  const addresses = options.addresses ?? (() => reachableAddresses().lan);
  let started = false;
  let on = false;
  let error: string | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let applying = Promise.resolve();
  let tellParent: ((answer: object) => void) | null = null;
  let toldParent = "";

  /** Security: a page on the internet can point its own name at a private address, so only a request that names the
   * address it arrived on is answered. */
  const guarded: Handle = async (req, res) => {
    const host = req.headers.host?.trim().toLowerCase();
    if (!host || !listeners.addresses().some((address) => host === `${address}:${options.port}`)) {
      res.writeHead(421, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ error: "misdirected: this listener answers only this computer's own network address" }));
      return;
    }
    return options.handle(req, res);
  };
  const listeners = createAddressListeners({
    port: options.port, handle: guarded, attach: options.attach,
    peerAllowed: (socket) => privateConnection(socket.localAddress, socket.remoteAddress),
    log: (line) => log(`lan: ${line}`),
  });

  async function bind(): Promise<void> {
    const wanted = on ? addresses() : [];
    const { opened, failures } = await listeners.set(wanted);
    for (const address of opened) log(`lan: listening on ${address}:${options.port}`);
    error = !on ? null
      : listeners.addresses().length === 0 ? (failures.length ? `could not listen on this network (${failures.join("; ")})` : "this computer has no address on a home or office network")
      : failures.length ? `could not listen on ${failures.join("; ")}` : null;
    if (error) log(`lan: ${error}`);
  }

  const reconcile = () => {
    applying = applying.then(() => (started ? bind() : undefined)).catch((failure: Error) => log(`lan: ${failure.message}`));
    return applying;
  };

  /** The desktop app hears what changed by itself: a new Wi-Fi network, or an address that went away. */
  function announce(): void {
    const answer = JSON.stringify(share.state());
    if (!tellParent || answer === toldParent) return;
    toldParent = answer;
    tellParent({ type: "perseva:lan-share-state", ...share.state() });
  }

  const share = {
    /** Takes effect once the main listener is up; until then it is remembered. */
    apply(wanted: boolean): Promise<void> {
      on = wanted;
      if (timer) clearInterval(timer);
      timer = on ? setInterval(() => void reconcile().then(announce), FOLLOW_MS) : null;
      timer?.unref?.();
      return reconcile();
    },
    start(): Promise<void> {
      started = true;
      return reconcile().then(announce);
    },
    url(): string | null {
      const address = listeners.addresses()[0];
      return address ? `http://${address}:${options.port}` : null;
    },
    state(): LanShareState {
      return { on, url: share.url(), listening: listeners.addresses(), error };
    },
    /** The desktop app's private message; anything else is not ours. Replies with the state once it is applied. */
    receive(message: unknown, reply: (answer: object) => void): boolean {
      if (!message || typeof message !== "object" || (message as { type?: unknown }).type !== "perseva:lan-share") return false;
      tellParent = reply;
      void share.apply((message as { on?: unknown }).on === true).then(() => {
        toldParent = JSON.stringify(share.state());
        reply({ type: "perseva:lan-share-state", ...share.state() });
      });
      return true;
    },
    async close(): Promise<void> {
      started = false;
      if (timer) clearInterval(timer);
      timer = null;
      await applying;
      await listeners.close();
    },
  };
  return share;
}
