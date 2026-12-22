import RFB from "@novnc/novnc";
import { DESKTOP_VIEWER_TARGET } from "../../shared/desktop-viewer";
import { shareClipboard } from "./desktop-clipboard";

export interface DesktopConnectionEvents {
  connected(): void;
  disconnected(): void;
  clipboard?(text: string): void;
}

/** The connection never came up: the link was wrong, the desktop is gone, or it did not answer in time. */
export class DesktopUnreachable extends Error {
  readonly invalid: boolean;
  constructor(invalid = false) {
    super(invalid ? "invalid desktop link" : "desktop unreachable");
    this.invalid = invalid;
  }
}

/** Security: only desktop pixels and input cross the VM boundary. The app's own noVNC client talks RFB through the
 * desktop proxy; the VM never supplies page code. A VPS opens its tunnel first; a Local VM's viewer runs with it. */
export async function connectDesktop(screen: HTMLElement, target: string, options: {
  threadId?: string | null;
  signal: AbortSignal;
  events: DesktopConnectionEvents;
}): Promise<DesktopClient> {
  if (!DESKTOP_VIEWER_TARGET.test(target)) throw new DesktopUnreachable(true);
  const { signal: cancelled, events } = options;
  const signal = AbortSignal.any([cancelled, AbortSignal.timeout(30_000)]);
  if (target.startsWith("vps/")) {
    const query = options.threadId ? `?${new URLSearchParams({ threadId: options.threadId })}` : "";
    const joined = await fetch(`/api/bots/${target.slice(4)}/computer/join${query}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}", signal,
    });
    if (!joined.ok) throw new DesktopUnreachable();
  }
  const path = `/api/desktop-viewer/${target}`;
  const response = await fetch(path, { signal, credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new DesktopUnreachable();
  const config = await response.json();
  cancelled.throwIfAborted();
  const websocket = new URL(`${path}/websockify`, location.href);
  websocket.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const client = new RFB(screen, websocket.href, {
    credentials: { password: config.password ?? "", username: "", target: "" },
  });
  client.scaleViewport = true;
  client.background = "var(--color-inset)";
  let ended = false;
  const deadline = setTimeout(() => { client.disconnect(); end(); }, 15_000);
  function end() {
    clearTimeout(deadline);
    if (ended || cancelled.aborted) return;
    ended = true;
    events.disconnected();
  }
  cancelled.addEventListener("abort", () => clearTimeout(deadline), { once: true });
  client.addEventListener("connect", () => {
    clearTimeout(deadline);
    if (!cancelled.aborted) events.connected();
  });
  client.addEventListener("disconnect", end);
  const clipboard = shareClipboard(client, screen, { signal: cancelled });
  client.addEventListener("clipboard", (event) => {
    if (cancelled.aborted) return;
    clipboard.fromDesktop(event.detail.text);
    events.clipboard?.(event.detail.text);
  });
  return Object.assign(client, { copied: clipboard.copied });
}

/** A connected desktop: `copied` says the person just copied there by a control of the app's own (a phone's Copy key). */
export type DesktopClient = RFB & { copied(): void };

/** Text typed for the desktop, a key at a time, without reading the clipboard; non-Latin text uses Unicode keysyms. */
export function typeOnDesktop(client: Pick<RFB, "sendKey">, text: string): void {
  for (const char of text) {
    const code = char.codePointAt(0)!;
    client.sendKey(code === 10 || code === 13 ? 0xff0d : code === 9 ? 0xff09 : code <= 255 ? code : 0x01000000 | code, null);
  }
}

/** The keys that are not text, by the name a keyboard event gives them, as the X keysym the desktop reads. */
const DESKTOP_KEYS: Readonly<Record<string, number>> = {
  Backspace: 0xff08, Tab: 0xff09, Enter: 0xff0d, Escape: 0xff1b, Delete: 0xffff, Home: 0xff50, End: 0xff57,
  ArrowLeft: 0xff51, ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54, PageUp: 0xff55, PageDown: 0xff56,
};

/** Presses one named key on the desktop; false for a key that is text, which is typed instead. */
export function pressOnDesktop(client: Pick<RFB, "sendKey">, key: string): boolean {
  const keysym = DESKTOP_KEYS[key];
  if (keysym === undefined) return false;
  client.sendKey(keysym, key);
  return true;
}
