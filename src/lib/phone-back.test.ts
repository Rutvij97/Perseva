// Copyright (c) 2026 the Perseva authors.
// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { escapeLayer, phoneBackLayer, phoneBackStep, stillOnTop, type PhoneBackState } from "./phone-back";
import { inLayer, popupOpen, topLayer } from "./top-layer";

const nothing: PhoneBackState = { popupOpen: false, settingsPageOpen: false, inboxOpen: false, inboxReading: false, appSettingsOpen: false, botSettingsOpen: false, computerOpen: false, activityOpen: false, inspectorOpen: false, tabPageOpen: false, chatOverList: false };

function add(html: string): HTMLElement {
  document.body.insertAdjacentHTML("beforeend", html);
  return document.body.lastElementChild as HTMLElement;
}

beforeEach(() => {
  // The test document lays nothing out, so every element in it counts as showing unless a test hides it.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    return (this.hasAttribute("hidden") ? [] : [{}]) as unknown as DOMRectList;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("the phone app's Back button", () => {
  it("closes what is on top first, one thing at a time", () => {
    const all: PhoneBackState = { popupOpen: true, settingsPageOpen: true, inboxOpen: true, inboxReading: true, appSettingsOpen: true, botSettingsOpen: true, computerOpen: true, activityOpen: true, inspectorOpen: true, tabPageOpen: true, chatOverList: true };
    const order = ["popup", "settings-page", "inbox-reading", "inbox", "app-settings", "bot-settings", "computer", "activity", "inspector", "tab", "list"] as const;
    const flags = ["popupOpen", "settingsPageOpen", "inboxReading", "inboxOpen", "appSettingsOpen", "botSettingsOpen", "computerOpen", "activityOpen", "inspectorOpen", "tabPageOpen", "chatOverList"] as const;
    let state = all;
    for (const [index, step] of order.entries()) {
      expect(phoneBackStep(state)).toBe(step);
      state = { ...state, [flags[index]!]: false };
    }
    expect(phoneBackStep(state)).toBeNull();
  });

  it("goes from a chat to the bot list, and leaves the app alone at the list", () => {
    expect(phoneBackStep({ ...nothing, chatOverList: true })).toBe("list");
    expect(phoneBackStep(nothing), "the app steps aside").toBeNull();
  });

  it("goes from another tab to Chats before the app steps aside", () => {
    expect(phoneBackStep({ ...nothing, tabPageOpen: true })).toBe("tab");
    expect(phoneBackStep({ ...nothing, tabPageOpen: true, appSettingsOpen: true }), "settings opened from You close first").toBe("app-settings");
  });

  it("finds the surface on top: the last one showing, a native dialog included", () => {
    expect(topLayer(document)).toBeNull();
    const settings = add(`<div role="dialog"><button data-settings-phone-back></button></div>`);
    expect(phoneBackLayer(document)).toMatchObject({ top: settings, closesOnEscape: false });
    expect(phoneBackLayer(document).settingsBack).not.toBeNull();
    add(`<div role="menu" hidden></div>`);
    expect(topLayer(document), "a menu that is not showing is not on top").toBe(settings);
    settings.querySelector("[data-settings-phone-back]")!.setAttribute("hidden", "");
    expect(phoneBackLayer(document), "a back button the layout hides is not a way back: Escape closes the page").toMatchObject({ settingsBack: null, closesOnEscape: true });
    const threadActions = add(`<div role="group" data-thread-overlay></div>`);
    expect(topLayer(document), "a conversation's actions count as open over the list").toBe(threadActions);
    threadActions.remove();
    const native = add(`<dialog open></dialog>`);
    expect(phoneBackLayer(document)).toMatchObject({ top: native, closesOnEscape: true });
    const inbox = add(`<section role="dialog" data-inbox-panel="sheet"></section>`);
    expect(phoneBackLayer(document), "the inbox closes through its own state").toMatchObject({ top: inbox, closesOnEscape: false });
  });

  it("presses Escape from inside the surface, and knows whether anything took it", () => {
    const quiet = add(`<div role="dialog"><button>one</button></div>`);
    expect(escapeLayer(document, quiet), "nobody listened").toBe(false);

    const heard: string[] = [];
    const own = add(`<div role="dialog"></div>`);
    own.addEventListener("keydown", (event) => { heard.push("own"); event.stopPropagation(); });
    expect(escapeLayer(document, own), "a surface that stops the key has acted on it, open or not").toBe(true);

    const marks = add(`<div role="dialog"></div>`);
    window.addEventListener("keydown", (event) => { if (event.target === marks) event.preventDefault(); });
    expect(escapeLayer(document, marks), "so has one that marks it handled").toBe(true);
    expect(heard).toEqual(["own"]);
  });

  it("sends a list's key to the field that owns it", () => {
    const field = add(`<input>`) as HTMLInputElement;
    const list = add(`<div role="listbox"></div>`);
    let closed = false;
    field.addEventListener("keydown", (event) => { if (event.key === "Escape") { closed = true; event.stopPropagation(); } });
    field.focus();
    expect(escapeLayer(document, list)).toBe(true);
    expect(closed, "the field beside the list heard it").toBe(true);

    const dialog = add(`<div role="dialog"></div>`);
    let heardInDialog = false;
    dialog.addEventListener("keydown", () => { heardInDialog = true; });
    escapeLayer(document, dialog);
    expect(heardInDialog, "a dialog hears it itself, wherever the focus is").toBe(true);
  });

  it("closes a native dialog through its own cancel", () => {
    const native = add(`<dialog open></dialog>`) as HTMLDialogElement;
    native.close = vi.fn();
    expect(escapeLayer(document, native)).toBe(true);
    expect(native.close).toHaveBeenCalledOnce();
    const kept = add(`<dialog open></dialog>`) as HTMLDialogElement;
    kept.close = vi.fn();
    kept.addEventListener("cancel", (event) => event.preventDefault());
    escapeLayer(document, kept);
    expect(kept.close, "a dialog that refuses to cancel stays").not.toHaveBeenCalled();
  });

  it("lets a late step close only a surface that is still on top and stands by itself", () => {
    const page = add(`<div role="dialog"><div role="alertdialog" id="confirm"></div></div>`);
    const confirm = page.querySelector<HTMLElement>("#confirm")!;
    expect(stillOnTop(document, confirm), "a confirmation inside a page keeps its own buttons").toBe(false);
    confirm.remove();
    expect(stillOnTop(document, page)).toBe(true);
    add(`<div role="menu"></div>`);
    expect(stillOnTop(document, page), "something else opened meanwhile").toBe(false);
    page.remove();
    expect(stillOnTop(document, page), "it closed by itself").toBe(false);
  });

  it("tells the bot list which Escape is its own", () => {
    const drawerButton = add(`<button>in the list</button>`);
    const panel = add(`<div role="dialog"><button id="inside">in a panel</button></div>`);
    expect(inLayer(drawerButton), "a key from the list itself closes the list, with a side panel open").toBe(false);
    expect(inLayer(panel.querySelector("#inside"))).toBe(true);
    expect(popupOpen(document)).toBe(false);
    add(`<div role="menu"></div>`);
    expect(popupOpen(document), "an open menu takes the key first").toBe(true);
  });
});
