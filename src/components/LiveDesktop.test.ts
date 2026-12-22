// @vitest-environment happy-dom
// The live desktop's own lifecycle, with the connection played by the test.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Events = { connected(): void; disconnected(): void };
const fixture = vi.hoisted(() => ({
  attempts: [] as Array<{ target: string; events: Events; client: { focus: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; focusOnClick?: boolean } }>,
  refuse: false,
  typed: [] as string[],
  touch: false,
}));
vi.mock("@/lib/desktop-connection", () => ({
  connectDesktop: async (_screen: HTMLElement, target: string, options: { events: Events }) => {
    if (fixture.refuse) throw new Error("unreachable");
    const client = { focus: vi.fn(), disconnect: vi.fn() };
    fixture.attempts.push({ target, events: options.events, client });
    return client;
  },
  typeOnDesktop: (_client: unknown, text: string) => fixture.typed.push(text),
  pressOnDesktop: (_client: unknown, key: string) => {
    if (!["Backspace", "Delete", "Tab", "Escape", "Enter", "ArrowLeft"].includes(key)) return false;
    fixture.typed.push(`<${key}>`);
    return true;
  },
}));
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useCaptionChrome: () => ({ padClass: undefined, dragProps: {}, noDragStyle: undefined }),
  useDesktopCapabilities: () => ({ ready: true, capabilities: { windowChrome: "native" } }),
}));

const { LiveDesktop } = await import("./LiveDesktop");
const css = readFileSync("src/styles.css", "utf8");
const noDragSelector = /\/\* Window drag regions\.[\s\S]*?\*\/\s*([^{]+)\{\s*-webkit-app-region: no-drag;/.exec(css)![1].trim();
let root: Root;
let props: Parameters<typeof LiveDesktop>[0];
const draw = (patch: Partial<typeof props> = {}) => {
  props = { ...props, ...patch };
  flushSync(() => root.render(createElement(LiveDesktop, props)));
};
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const state = () => document.querySelector<HTMLElement>("[data-live-desktop]")?.dataset.state;
const button = (label: string) => [...document.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label || candidate.getAttribute("aria-label") === label);

const mount = async () => {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  draw();
  await settle();
};

beforeEach(async () => {
  fixture.attempts = [];
  fixture.refuse = false;
  fixture.typed = [];
  fixture.touch = false;
  window.matchMedia = ((query: string) => ({ matches: fixture.touch && query === "(pointer: coarse)" })) as typeof window.matchMedia;
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  props = {
    target: "local/shared", threadId: "thread", name: "Scout", poster: null, expanded: false,
    onExpandedChange: vi.fn(), onHandBack: vi.fn(), handingBack: false, onUnreachable: vi.fn(),
  };
  draw();
  await settle();
});
afterEach(() => {
  root.unmount();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("the live desktop", () => {
  it("takes the keyboard once the desktop answers", () => {
    expect(state()).toBe("connecting");
    flushSync(() => fixture.attempts[0]!.events.connected());
    expect(state()).toBe("connected");
    expect(fixture.attempts[0]!.client.focus).toHaveBeenCalled();
  });

  it("a desktop that never answers is reported, so the computer goes back to the bot", () => {
    flushSync(() => fixture.attempts[0]!.events.disconnected());
    expect(props.onUnreachable).toHaveBeenCalledTimes(1);
  });

  it("a connection the server refuses is reported the same way", async () => {
    root.unmount();
    fixture.refuse = true;
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    draw({ onUnreachable: vi.fn() });
    await settle();
    expect(props.onUnreachable).toHaveBeenCalledTimes(1);
  });

  it("a drop mid-session reconnects once by itself, then offers Reconnect", async () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    flushSync(() => fixture.attempts[0]!.events.connected());
    flushSync(() => fixture.attempts[0]!.events.disconnected());
    expect(state()).toBe("disconnected");
    expect(props.onUnreachable).not.toHaveBeenCalled();
    await wait(1_200);
    expect(fixture.attempts).toHaveLength(2);
    expect(fixture.attempts[0]!.client.disconnect).toHaveBeenCalled();
    flushSync(() => fixture.attempts[1]!.events.disconnected());
    await wait(1_500);
    expect(fixture.attempts, "no endless reconnect loop").toHaveLength(2);
    flushSync(() => button("Reconnect")!.click());
    await settle();
    expect(fixture.attempts).toHaveLength(3);
  });

  it("closes its connection when it goes away", () => {
    const client = fixture.attempts[0]!.client;
    root.unmount();
    expect(client.disconnect).toHaveBeenCalled();
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  it("full screen keeps the same connection and offers Exit, typing and Hand back", async () => {
    flushSync(() => fixture.attempts[0]!.events.connected());
    draw({ expanded: true });
    await settle();
    expect(fixture.attempts, "growing the view must not reconnect").toHaveLength(1);
    const field = document.querySelector<HTMLInputElement>("input[aria-label='Text to type on the desktop']")!;
    flushSync(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(field, "hunter2");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    flushSync(() => field.form!.requestSubmit());
    expect(fixture.typed).toEqual(["hunter2"]);
    flushSync(() => button("Exit fullscreen")!.click());
    expect(props.onExpandedChange).toHaveBeenCalledWith(false);
    flushSync(() => button("Hand control back")!.click());
    expect(props.onHandBack).toHaveBeenCalledTimes(1);
  });

  // On macOS and frameless Windows the sidebar, chat header and frame bar under the full-screen desktop are window
  // drag regions, and Electron ignores z-index for them, so a press on the top of the live screen moved the window.
  it("full screen opts the live screen out of the window drag regions beneath it", () => {
    const desktop = () => document.querySelector<HTMLElement>("[data-live-desktop]")!;
    expect(desktop().matches(noDragSelector), "in the side panel nothing changes").toBe(false);
    draw({ expanded: true });
    expect(desktop().matches(noDragSelector)).toBe(true);
    draw({ expanded: false });
    expect(desktop().matches(noDragSelector)).toBe(false);
  });
});

describe("the live desktop on a phone", () => {
  const SENTINEL = "\u200b";
  const field = () => document.querySelector<HTMLTextAreaElement>("textarea[data-desktop-keys]")!;
  const edit = (value: string, init: { inputType?: string; isComposing?: boolean } = {}) => flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), value);
    field().dispatchEvent(new InputEvent("input", { bubbles: true, inputType: init.inputType ?? "insertText", isComposing: init.isComposing ?? false }));
  });
  const key = (name: string, keyCode: number) => flushSync(() => {
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    Object.defineProperty(event, "keyCode", { value: keyCode });
    field().dispatchEvent(event);
  });
  const phone = async () => {
    root.unmount();
    document.body.innerHTML = "";
    fixture.attempts = [];
    fixture.touch = true;
    await mount();
    flushSync(() => fixture.attempts[0]!.events.connected());
  };

  it("has no hidden field on a computer, where the desktop takes the keyboard itself", () => {
    flushSync(() => fixture.attempts[0]!.events.connected());
    expect(field()).toBeNull();
    expect(fixture.attempts[0]!.client.focusOnClick).toBeUndefined();
  });

  it("a tap on the desktop is a click there and nothing else: the keyboard comes up from its own key", async () => {
    await phone();
    expect(fixture.attempts[0]!.client.focusOnClick, "a tap must not move the caret to the picture").toBe(false);
    expect(fixture.attempts[0]!.client.focus, "nor may connecting").not.toHaveBeenCalled();
    const screen = document.querySelector<HTMLElement>("[role='application']")!;
    flushSync(() => screen.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" })));
    expect(document.activeElement, "a tap must not raise the keyboard over the picture").not.toBe(field());
    flushSync(() => button("Keyboard")!.click());
    expect(document.activeElement).toBe(field());
    expect(button("Tab"), "the keys a phone keyboard lacks appear while typing").toBeDefined();
    expect(button("Esc")).toBeDefined();
    flushSync(() => button("Tab")!.click());
    expect(fixture.typed).toEqual(["<Tab>"]);
  });

  it("sends each letter as it is typed, also while the keyboard is still composing the word", async () => {
    await phone();
    field().focus();
    edit(`${SENTINEL}h`, { isComposing: true });
    edit(`${SENTINEL}he`, { isComposing: true });
    edit(`${SENTINEL}hey`, { isComposing: true });
    expect(fixture.typed).toEqual(["h", "e", "y"]);
    // The keyboard takes a letter back, then finishes the word.
    edit(`${SENTINEL}he`, { isComposing: true, inputType: "deleteContentBackward" });
    flushSync(() => field().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "he" })));
    expect(fixture.typed).toEqual(["h", "e", "y", "<Backspace>"]);
    expect(field().value, "ready for the next word").toBe(SENTINEL);
    edit(`${SENTINEL}!`);
    expect(fixture.typed.at(-1)).toBe("!");
    expect(field().value).toBe(SENTINEL);
  });

  it("passes on Backspace with nothing typed here, a line break, and a key the keyboard does send as a key", async () => {
    await phone();
    field().focus();
    edit("", { inputType: "deleteContentBackward" });
    expect(fixture.typed).toEqual(["<Backspace>"]);
    expect(field().value).toBe(SENTINEL);
    edit(`${SENTINEL}\n`, { inputType: "insertLineBreak" });
    expect(fixture.typed).toEqual(["<Backspace>", "\n"]);
    key("Enter", 13);
    // Some keyboards edit the field for a key that was already taken: it is not sent twice.
    edit(`${SENTINEL}\n`, { inputType: "insertLineBreak" });
    expect(fixture.typed).toEqual(["<Backspace>", "\n", "<Enter>"]);
    key("Unidentified", 229);
    expect(fixture.typed).toHaveLength(3);
  });

  it("the phone's Back in full screen leaves full screen, and is not typed on the desktop", async () => {
    await phone();
    draw({ expanded: true });
    field().focus();
    const back = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    flushSync(() => field().dispatchEvent(back));
    expect(props.onExpandedChange).toHaveBeenCalledWith(false);
    expect(back.defaultPrevented, "so nothing under the full screen closes with it").toBe(true);
    expect(fixture.typed).toEqual([]);
    expect(document.querySelector("[data-live-desktop]")!.getAttribute("role")).toBe("dialog");
  });

  it("types nothing while the desktop is not connected", async () => {
    await phone();
    flushSync(() => fixture.attempts[0]!.events.disconnected());
    expect(field().disabled).toBe(true);
  });
});

