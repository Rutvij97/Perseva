// Copy can freeze in the boot language in three places: a module-scope table, a message parked in state, and a sentence
// from a plain helper.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { t } from "@/lib/i18n";
import { screenPreviewFailure } from "@/lib/screen-preview";

const capabilities: DesktopCapabilities = {
  host: { platform: "linux", label: "Ubuntu", session: "x11", packaged: true },
  windowChrome: "native",
  screenPreview: { available: true, interaction: "portal-picker" },
  dictation: { available: false, engine: "none", onDevice: false },
  localComputer: { available: false, support: "supported", enabled: false, status: "disabled" },
};

vi.mock("./DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities, ready: true }),
}));

const { LocalScreenPreview } = await import("./LocalScreenPreview");
await import("./CloudScreenPreview");

describe("computer panel translation", () => {
  it("resolves the local preview's phase copy at render, not at import", () => {
    expect(renderToStaticMarkup(createElement(LocalScreenPreview))).toContain(
      t("computer.screen.idle"),
    );
  });

  it("hands the caller a key for a failed screen request, not a sentence", () => {
    const failure = screenPreviewFailure(new DOMException("cancelled", "AbortError"));
    expect(failure).toMatchObject({ ok: false, phase: "cancelled" });
  });
});

