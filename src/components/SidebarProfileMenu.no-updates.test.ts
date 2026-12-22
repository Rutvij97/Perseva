// Copyright (c) 2026 the Perseva authors.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { UpdaterState } from "@/lib/updater";

const fixture = vi.hoisted(() => ({ update: { status: "error", message: "Fixture update failed" } as UpdaterState }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: { config: {} }, dispatch: vi.fn() }) }));
vi.mock("@/lib/updater", async (original) => ({ ...(await original<typeof import("@/lib/updater")>()), useUpdaterState: () => fixture.update }));
vi.mock("./SidebarPhoneButton", () => ({ useSidebarPhoneStatus: () => ({ kind: "unavailable" }) }));

import { SidebarProfileMenu } from "./SidebarProfileMenu";

afterEach(() => { vi.unstubAllGlobals(); });

it.each([true, false])("offers no update in this edition, which has no release channel yet: nothing of an updater's state reaches the account button (desktop updater present: %s)", (desktop) => {
  vi.stubGlobal("window", { ogb: desktop ? { updater: {} } : {} });
  const html = renderToStaticMarkup(createElement<{ iconOnly: boolean }>(SidebarProfileMenu, { iconOnly: false }));
  expect(html).toContain('aria-haspopup="menu"');
  expect(html).not.toContain("Fixture update failed");
  expect(html).not.toContain("bg-danger");
});
