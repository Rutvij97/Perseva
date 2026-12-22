import type RFB from "@novnc/novnc";
import { copyText } from "./copy-text";

const CONTROL_L = 0xffe3;
/** How long after the person's own copy the desktop's clipboard may reach this device's. */
export const COPY_WINDOW_MS = 4_000;
/** How long the browser is given to deliver a paste before the clipboard is asked for directly. */
export const PASTE_EVENT_WAIT_MS = 250;
/** The most text one paste carries to the desktop. */
export const PASTE_MAX_CHARS = 262_144;

type Keys = Pick<RFB, "sendKey">;
/** With Command, the keys that mean the same with Control on the desktop: select all, copy, cut, undo, redo, find, save. */
const EDITING_KEYS = "acxzyfs";

/** Whether this device's shortcuts are made with Command: a Mac, or an iPad or iPhone with a keyboard. */
export function commandIsTheShortcutKey(platform = typeof navigator === "undefined" ? "" : navigator.platform): boolean {
  return /^(Mac|iPhone|iPad|iPod)/.test(platform);
}

const keysymOf = (key: string) => {
  const code = key.toLowerCase().codePointAt(0)!;
  return code <= 0xff ? code : 0x01000000 | code;
};

/** Control with one key, as the desktop reads a shortcut. `controlHeld`: the desktop already has Control down. */
export function sendShortcut(client: Keys, key: string, code: string | null, controlHeld = false): void {
  if (!controlHeld) client.sendKey(CONTROL_L, "ControlLeft", true);
  client.sendKey(keysymOf(key), code, true);
  client.sendKey(keysymOf(key), code, false);
  if (!controlHeld) client.sendKey(CONTROL_L, "ControlLeft", false);
}

/** Puts `text` on the desktop's clipboard and pastes it there. */
export function pasteOnDesktop(client: Keys & Pick<RFB, "clipboardPasteFrom">, text: string, controlHeld = false): void {
  if (!text) return;
  client.clipboardPasteFrom(text.slice(0, PASTE_MAX_CHARS));
  sendShortcut(client, "v", "KeyV", controlHeld);
}

/**
 * Copy and paste between this device and a bot's desktop, each on the person's own gesture and never otherwise: the
 * desktop is given this device's clipboard only when the person pastes into it, and its own clipboard reaches this
 * device only just after the person copied there with the shortcut or the app's own Copy key. A desktop
 * the person is only watching can neither read their clipboard nor replace it.
 *
 * On a Mac, Command is the shortcut key here and Control is the one on the desktop, so Command with a key is sent as
 * Control with that key, and Command itself is not sent at all.
 */
export function shareClipboard(client: RFB, screen: HTMLElement, options: {
  signal: AbortSignal;
  command?: boolean;
  now?: () => number;
  copy?: (text: string) => unknown;
  read?: () => Promise<string>;
}): { copied(): void; fromDesktop(text: string): void } {
  const { signal, command = commandIsTheShortcutKey(), now = Date.now, copy = copyText } = options;
  const read = options.read ?? (async () => (await navigator.clipboard?.readText?.()) ?? "");
  /** Set when the person pressed paste, until the browser has delivered it. */
  let awaited: ReturnType<typeof setTimeout> | undefined;
  signal.addEventListener("abort", () => clearTimeout(awaited), { once: true });
  let copiedAt = -Infinity;
  /** When the desktop was last known to hold Control for a paste the browser is about to deliver. */
  let controlAt = -Infinity;
  /** Keys taken here on the way down, so the desktop is not sent their way up alone. */
  const taken = new Set<string>();
  const copied = () => { copiedAt = now(); };
  const take = (event: KeyboardEvent, withDefault = false) => {
    event.stopPropagation();
    if (!withDefault) event.preventDefault();
    taken.add(event.code);
  };

  screen.addEventListener("keydown", (event) => {
    if (command && event.key === "Meta") return take(event, true);
    if (!(command ? event.metaKey : event.ctrlKey) || event.altKey || event.key.length !== 1) return;
    const key = event.key.toLowerCase();
    // Left to the browser, which answers with a paste event carrying the text: no permission is asked for.
    if (key === "v") {
      controlAt = command ? -Infinity : now();
      // Where no paste event follows (a shell that takes the shortcut for itself), the clipboard is asked for instead.
      clearTimeout(awaited);
      const asked = awaited = setTimeout(() => void read().then((text) => { if (!signal.aborted && awaited === asked) { awaited = undefined; pasteOnDesktop(client, text); } }, () => {}), PASTE_EVENT_WAIT_MS);
      return take(event, true);
    }
    if (key === "c" || key === "x") copied();
    if (!command) return;
    // Command with any other key is this device's own shortcut (quit, close, hide): the desktop is sent nothing.
    const editing = EDITING_KEYS.includes(key);
    take(event, !editing);
    if (editing) sendShortcut(client, key, event.code);
  }, { capture: true, signal });
  screen.addEventListener("keyup", (event) => {
    if (taken.delete(event.code) || (command && (event.metaKey || event.key === "Meta"))) event.stopPropagation();
  }, { capture: true, signal });

  const within = () => screen.contains(document.activeElement);
  document.addEventListener("paste", (event) => {
    if (!within()) return;
    event.preventDefault();
    clearTimeout(awaited);
    awaited = undefined;
    // Pressed as Control and V, the desktop was already sent Control; from a menu, or with Command, it was not.
    pasteOnDesktop(client, event.clipboardData?.getData("text/plain") ?? "", now() - controlAt < 1_500);
  }, { signal });
  // A menu's Copy or Cut (the app's own Edit menu) arrives as these, with no key to read.
  for (const [type, key] of [["copy", "c"], ["cut", "x"]] as const) {
    document.addEventListener(type, (event) => {
      if (!within()) return;
      event.preventDefault();
      copied();
      sendShortcut(client, key, key === "c" ? "KeyC" : "KeyX");
    }, { signal });
  }

  return {
    copied,
    fromDesktop(text: string): void {
      if (!text || now() - copiedAt > COPY_WINDOW_MS) return;
      // One copy by the person lets one text through: what the desktop sets after that is not theirs.
      copiedAt = -Infinity;
      void copy(text);
    },
  };
}
