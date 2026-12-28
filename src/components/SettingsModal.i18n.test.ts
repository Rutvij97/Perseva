// The trap is module scope: SECTIONS is built once at import time, and a label resolved there would keep the boot
// language.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { StoreProvider } from "@/state/store";

// No DOM here: the screen only asks whether the desktop bridge is there, so an empty window answers as a browser tab
// does.
beforeAll(() => {
  (globalThis as { window?: unknown }).window ??= {};
  // The skin picker reads the attribute main.tsx stamps before first paint.
  (globalThis as { document?: unknown }).document ??= { documentElement: { dataset: {} } };
});

// Pinned to Advanced: these cover the Advanced rail. Analytics (mocked below) boots PostHog on import, which wants a
// real browser.
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => true, setAdvancedMode: () => {} }));

async function renderSettings(): Promise<string> {
  const { SettingsModal } = await import("./SettingsModal");
  return renderToStaticMarkup(createElement(StoreProvider, null, createElement(SettingsModal)));
}

describe("Settings → General", () => {

  it("stays English when no language is picked", async () => {
    const en = await renderSettings();
    expect(en).toContain("Settings");
    expect(en).toContain("Model providers");
    expect(en).toContain("Stop after no progress for");
  });

  it("opens on the list of sections on a phone and keeps the rail on a wide window", async () => {
    const html = await renderSettings();
    expect(html).toMatch(/data-settings-phone-(title|back)/);
    expect(html).not.toContain("<optgroup");
    expect(html).toMatch(/<nav[^>]*hidden[^>]*md:flex/);
    expect(html).toContain('id="app-settings-title" class="sr-only"');
  });
});
