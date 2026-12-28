import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ChromeRow } from "./ChromeRow";

const props: ComponentProps<typeof ChromeRow> = {
  botName: "Scout", tabs: [], nav: { url: "about:blank", loading: false, canGoBack: false, canGoForward: false },
  connected: false, control: null, takeStatus: "", commandsReady: false, profileName: "Work", fullscreen: false, maximized: false, menu: null,
  onCommand: vi.fn(), onAddress: vi.fn(), onTake: vi.fn(), onHandBack: vi.fn(), onFullscreen: vi.fn(), onMaximize: vi.fn(), onProfiles: vi.fn(),
};

describe("browser window controls", () => {
  it.each([
    ["en", "Maximize (fill the app window)", "Full screen (whole display)", "Maximize", "Full screen"],
  ])("distinguishes the app window from the whole display in %s", (_locale, maximizeHint, fullscreenHint, maximize, fullscreen) => {
    const html = renderToStaticMarkup(createElement(ChromeRow, props));
    expect(html).toContain(`title="${maximizeHint}" aria-label="${maximize}"`);
    expect(html).toContain(`title="${fullscreenHint}" aria-label="${fullscreen}"`);
  });

  it.each([
    ["en", "Restore size", "Exit full screen"],
  ])("keeps restore and exit labels in %s", (_locale, restore, exit) => {
    const html = renderToStaticMarkup(createElement(ChromeRow, { ...props, maximized: true, fullscreen: true }));
    expect(html).toContain(`title="${restore}" aria-label="${restore}"`);
    expect(html).toContain(`title="${exit}" aria-label="${exit}"`);
  });
});
