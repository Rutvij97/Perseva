// @vitest-environment happy-dom
// Copyright (c) 2026 the Perseva authors.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", async (original) => ({ ...(await original<typeof import("@/state/store")>()), api: (...args: unknown[]) => fx.api(...args) }));

const { SoulSelfReviseCard } = await import("./SoulSwitch");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const bot = (patch: Record<string, unknown> = {}) => ({ id: "b 1", name: "Sprout", busy: false, ...patch }) as never;
const render = async (element: ReturnType<typeof createElement>) => { await act(async () => { root.render(element); }); };
const toggle = () => host.querySelector<HTMLButtonElement>('[role="switch"]')!;
const click = async () => { await act(async () => { toggle().click(); }); await act(async () => { await Promise.resolve(); }); };

beforeEach(() => {
  setLocale("en");
  fx.api.mockReset();
  fx.api.mockResolvedValue({});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
});

describe("letting a bot revise its own soul", () => {
  it("is on unless the person locked it, and locking sends that", async () => {
    await render(createElement(SoulSelfReviseCard, { bot: bot() }));
    expect(host.textContent).toContain("Let Sprout revise its own soul");
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    await click();
    expect(fx.api).toHaveBeenCalledWith("/api/bots/b%201", { method: "PATCH", body: JSON.stringify({ soulMode: "locked" }) });
    expect(toggle().getAttribute("aria-checked")).toBe("false");
  });

  it("unlocking sends null", async () => {
    await render(createElement(SoulSelfReviseCard, { bot: bot({ soulMode: "locked" }) }));
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    await click();
    expect(fx.api).toHaveBeenCalledWith("/api/bots/b%201", { method: "PATCH", body: JSON.stringify({ soulMode: null }) });
  });

  it("goes back and says so in the reader's words when the server refuses", async () => {
    fx.api.mockRejectedValue(new Error("refused"));
    await render(createElement(SoulSelfReviseCard, { bot: bot() }));
    await click();
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(host.querySelector('[role="alert"]')!.textContent).toBe("That did not save. Wait for the bot to finish its turn, then try again.");
    expect(host.textContent).not.toContain("refused");
  });

  it("follows the bot as the server announces it", async () => {
    await render(createElement(SoulSelfReviseCard, { bot: bot() }));
    await render(createElement(SoulSelfReviseCard, { bot: bot({ soulMode: "locked" }) }));
    expect(toggle().getAttribute("aria-checked")).toBe("false");
  });
});
