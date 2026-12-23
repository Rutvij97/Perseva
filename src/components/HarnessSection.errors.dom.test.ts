// @vitest-environment happy-dom
// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { act as reactAct } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createErrorReportRoutes, createErrorReports } from "../../server/core-host/error-reports.ts";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return { ...actual, api: (...args: unknown[]) => fx.api(...args) };
});

const { ApiError } = await import("@/state/store");
const { HarnessSection } = await import("./HarnessSection");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The real list and its real routes behind the app's request helper. */
function backend(receiver = "") {
  const reports = createErrorReports({ file: join(mkdtempSync(join(tmpdir(), "perseva-errors-page-")), "error-reports.json"), version: "0.1.153", platform: "darwin",
    installId: () => "install-1", home: "/Users/ada", user: "ada", receiver: () => receiver, fetch: (async () => new Response("{}")) as unknown as typeof fetch });
  const route = createErrorReportRoutes({ owner: () => true, refusal: "Only the owner.", reports });
  fx.api.mockImplementation(async (path: string, init: { method?: string; body?: string } = {}) => {
    let answer: { status: number; body: Record<string, unknown> } | undefined;
    await route({ req: {} as never, res: {} as never, url: new URL(`http://localhost${path}`), path, method: init.method ?? "GET", auth: {} as never,
      json: ((_res: unknown, status: number, body: Record<string, unknown>) => { answer = { status, body }; }) as never, readBody: (async () => (init.body ? JSON.parse(init.body) : null)) as never });
    if (!answer) throw new ApiError("Not found.", 404, {});
    if (answer.status >= 400) throw new ApiError(String(answer.body.error), answer.status, answer.body);
    return answer.body;
  });
  return reports;
}

let host: HTMLDivElement;
let root: Root;
const settle = async () => { for (let i = 0; i < 6; i++) await reactAct(async () => { await Promise.resolve(); }); };
async function page() {
  await reactAct(async () => { root.render(createElement(HarnessSection)); });
  await settle();
}
const card = () => host.querySelector("[data-harness-errors]");

beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await reactAct(async () => { root.unmount(); }); host.remove(); vi.clearAllMocks(); });

describe("Settings → Harness: when something breaks", () => {
  it("says nothing has broken, and, where there is nowhere to send a report, that nothing leaves the computer", async () => {
    backend();
    await page();
    expect(card()!.textContent).toContain("Nothing has broken.");
    expect(card()!.textContent).toContain("This copy of the app has nowhere to send them");
    expect(card()!.textContent).not.toContain("Each error is sent once");
  });

  it("shows sending as on from the start, and says so, where there is a receiver", async () => {
    backend("https://errors.example.test/reports");
    await page();
    expect(host.querySelector('[role="switch"][name="sendErrorReports"]')!.getAttribute("aria-checked")).toBe("true");
    expect(card()!.textContent).toContain("On unless you switch it off here.");
  });

  it("lists what broke, newest first, with how often, and nothing that names the person", async () => {
    const reports = backend("https://errors.example.test/reports");
    const failure = new TypeError("cannot read /Users/ada/notes");
    reports.note(failure, "turn");
    reports.note(failure, "turn");
    await page();
    const rows = [...host.querySelectorAll("[data-harness-error-row]")];
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("TypeError: cannot read ~/notes");
    expect(rows[0]!.textContent).toContain("2 times");
    expect(host.textContent).not.toContain("/Users/ada");
    expect(card()!.textContent).toContain("Each error is sent once");
  });

  it("switches sending on and off at the server, and clears the list", async () => {
    const reports = backend("https://errors.example.test/reports");
    reports.note(new Error("x"), "server");
    await page();
    const box = host.querySelector<HTMLButtonElement>('[role="switch"][name="sendErrorReports"]')!;
    await reactAct(async () => { box.click(); });
    await settle();
    expect(reports.sending()).toBe(false);
    expect(host.querySelector('[role="switch"][name="sendErrorReports"]')!.getAttribute("aria-checked")).toBe("false");
    const clear = [...host.querySelectorAll("button")].find((button) => button.textContent === "Clear the list")!;
    await reactAct(async () => { clear.click(); });
    await settle();
    expect(reports.recent()).toEqual([]);
    expect(card()!.textContent).toContain("Nothing has broken.");
    expect(reports.sending()).toBe(false);
    await reactAct(async () => { host.querySelector<HTMLButtonElement>('[role="switch"][name="sendErrorReports"]')!.click(); });
    await settle();
    expect(reports.sending()).toBe(true);
  });

  it("draws no card, and no error, on a server that has no such list", async () => {
    fx.api.mockImplementation(async () => { throw new ApiError("Not found.", 404, {}); });
    await page();
    expect(card()).toBeNull();
  });
});
