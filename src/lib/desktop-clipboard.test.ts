// @vitest-environment happy-dom
// Copy and paste between the person's device and a bot's desktop: on the person's gesture, and never otherwise.
import { afterEach, describe, expect, it, vi } from "vitest";

import { COPY_WINDOW_MS, PASTE_EVENT_WAIT_MS, shareClipboard } from "./desktop-clipboard";

const CONTROL = 0xffe3;
function desktop(command: boolean) {
  const screen = document.createElement("div");
  const canvas = document.createElement("canvas");
  canvas.tabIndex = 0;
  screen.append(canvas);
  document.body.append(screen);
  canvas.focus();
  const sent: string[] = [];
  /** What reached the desktop's own key handler, which sits on the canvas as noVNC's does. */
  const reached: string[] = [];
  canvas.addEventListener("keydown", (event) => reached.push(event.key));
  const client = {
    sendKey: (keysym: number, _code: string | null, down?: boolean) => sent.push(`${keysym === CONTROL ? "Ctrl" : String.fromCodePoint(keysym)}${down ? "↓" : "↑"}`),
    clipboardPasteFrom: (text: string) => sent.push(`clipboard=${text}`),
  };
  const control = new AbortController();
  let time = 1_000;
  const copy = vi.fn();
  const clipboard = shareClipboard(client as never, screen, { signal: control.signal, command, now: () => time, copy, read: async () => "asked for directly" });
  const press = (key: string, held: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean } = {}) => {
    const event = new KeyboardEvent("keydown", { key, code: `Key${key.toUpperCase()}`, bubbles: true, cancelable: true, ...held });
    canvas.dispatchEvent(event);
    return event;
  };
  const paste = (text: string) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => text } });
    canvas.dispatchEvent(event);
    return event;
  };
  return { screen, canvas, sent, reached, copy, clipboard, press, paste, wait: (ms: number) => { time += ms; }, end: () => { control.abort(); screen.remove(); } };
}

let open: ReturnType<typeof desktop> | undefined;
afterEach(() => { open?.end(); open = undefined; });

describe("on a Mac", () => {
  it("sends Command with an editing key as Control with that key, and never Command itself", () => {
    const d = open = desktop(true);
    d.press("Meta", { metaKey: true });
    const copyKey = d.press("c", { metaKey: true });
    expect(d.sent).toEqual(["Ctrl↓", "c↓", "c↑", "Ctrl↑"]);
    expect(copyKey.defaultPrevented).toBe(true);
    expect(d.reached).toEqual([]);
  });

  it("leaves this device's own shortcuts to this device: the desktop is sent nothing for them", () => {
    const d = open = desktop(true);
    const quit = d.press("q", { metaKey: true });
    expect(d.sent).toEqual([]);
    expect(d.reached).toEqual([]);
    expect(quit.defaultPrevented).toBe(false);
  });

  it("pastes what the person pasted: the text goes to the desktop's clipboard, then Control and V", () => {
    const d = open = desktop(true);
    const key = d.press("v", { metaKey: true });
    // The browser is left to answer with the paste itself.
    expect(key.defaultPrevented).toBe(false);
    expect(d.sent).toEqual([]);
    expect(d.paste("hello desktop").defaultPrevented).toBe(true);
    expect(d.sent).toEqual(["clipboard=hello desktop", "Ctrl↓", "v↓", "v↑", "Ctrl↑"]);
  });
});

describe("a paste the browser never delivers", () => {
  it("is asked of the clipboard instead, once, and not when the paste did arrive", async () => {
    vi.useFakeTimers();
    try {
      const d = open = desktop(true);
      d.press("v", { metaKey: true });
      d.paste("delivered by the browser");
      await vi.advanceTimersByTimeAsync(PASTE_EVENT_WAIT_MS * 2);
      expect(d.sent).toEqual(["clipboard=delivered by the browser", "Ctrl↓", "v↓", "v↑", "Ctrl↑"]);
      d.sent.length = 0;
      d.press("v", { metaKey: true });
      await vi.advanceTimersByTimeAsync(PASTE_EVENT_WAIT_MS * 2);
      expect(d.sent).toEqual(["clipboard=asked for directly", "Ctrl↓", "v↓", "v↑", "Ctrl↑"]);
    } finally { vi.useRealTimers(); }
  });
});

describe("on Windows or Linux", () => {
  it("lets Control with a key through as it is, and pastes with the Control the desktop already holds", () => {
    const d = open = desktop(false);
    d.press("c", { ctrlKey: true });
    expect(d.reached).toEqual(["c"]);
    expect(d.sent).toEqual([]);
    d.press("v", { ctrlKey: true });
    expect(d.reached).toEqual(["c"]);
    d.paste("from windows");
    expect(d.sent).toEqual(["clipboard=from windows", "v↓", "v↑"]);
  });

  it("sends Control itself when the paste came from a menu", () => {
    const d = open = desktop(false);
    d.paste("from the Edit menu");
    expect(d.sent).toEqual(["clipboard=from the Edit menu", "Ctrl↓", "v↓", "v↑", "Ctrl↑"]);
  });
});

describe("what the desktop copied", () => {
  it("reaches this device only just after the person copied there", () => {
    const d = open = desktop(true);
    d.clipboard.fromDesktop("set by a page on the desktop");
    expect(d.copy).not.toHaveBeenCalled();
    d.press("c", { metaKey: true });
    d.wait(300);
    d.clipboard.fromDesktop("what the person copied");
    expect(d.copy).toHaveBeenCalledExactlyOnceWith("what the person copied");
    // That copy is spent: a second text inside the same few seconds is the desktop's doing, not the person's.
    d.clipboard.fromDesktop("set again a moment later");
    expect(d.copy).toHaveBeenCalledTimes(1);
    d.wait(COPY_WINDOW_MS + 1);
    d.clipboard.fromDesktop("later, with nobody asking");
    expect(d.copy).toHaveBeenCalledTimes(1);
  });

  it("counts a copy key of the app's own, and not a right-click: opening a menu is not copying", () => {
    const d = open = desktop(false);
    d.canvas.dispatchEvent(new MouseEvent("pointerdown", { button: 2, bubbles: true }));
    d.clipboard.fromDesktop("set while a menu was open");
    expect(d.copy).not.toHaveBeenCalled();
    d.clipboard.copied();
    d.clipboard.fromDesktop("from the phone's Copy key");
    expect(d.copy.mock.calls.map(([text]) => text)).toEqual(["from the phone's Copy key"]);
  });

  it("takes nothing once the desktop is closed, and nothing pasted somewhere else on the page", () => {
    const d = open = desktop(true);
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(event, { clipboardData: { getData: () => "typed into the app" } });
    field.dispatchEvent(event);
    expect(d.sent).toEqual([]);
    field.remove();
    d.canvas.focus();
    d.end();
    document.body.append(d.screen);
    d.canvas.focus();
    d.paste("after it closed");
    expect(d.sent).toEqual([]);
  });
});
