// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import type { Action } from "@/state/store";

const server = vi.hoisted(() => ({ calls: [] as Array<{ path: string; init: RequestInit }>, settle: [] as Array<{ resolve(body: unknown): void; reject(error: Error): void }> }));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(),
  api: (path: string, init: RequestInit) => new Promise((resolve, reject) => { server.calls.push({ path, init }); server.settle.push({ resolve, reject }); }) }));
import { BehindStepNote } from "./BehindStepNote";

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  server.calls.length = 0; server.settle.length = 0;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const show = async (dispatch: (action: Action) => void) => act(async () => { root.render(createElement(BehindStepNote, { botId: "b1", threadId: "t1", botName: "Scout", dispatch })); });
const button = () => container.querySelector("button")!;

describe("the note under a message a working bot has not read yet", () => {
  it("says when the message will be read and offers to have it read now, naming what that stops and what it leaves", async () => {
    await show(() => {});
    expect(container.textContent).toBe("Reading this after the current stepStop this step and answer");
    expect(container.querySelector("[data-behind-step]")?.getAttribute("role")).toBe("status");
    expect(button().title).toBe("Stop the step Scout is on and answer this first. Work handed to others keeps running.");
  });

  it("asks the server once for this conversation, waits for the answer, and can be pressed again after it", async () => {
    const told: Action[] = [];
    await show((action) => told.push(action));
    await act(async () => button().click());
    expect(server.calls).toEqual([{ path: "/api/bots/b1/send-now", init: { method: "POST", body: JSON.stringify({ threadId: "t1" }) } }]);
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe("Stopping…");
    await act(async () => button().click());
    expect(server.calls).toHaveLength(1);
    await act(async () => server.settle[0]!.resolve({ ok: true, stopped: false, outcome: "read" }));
    expect(button().disabled).toBe(false);
    expect(button().textContent).toBe("Stop this step and answer");
    expect(told).toEqual([]);
  });

  it("says so when the server refuses, and lets the person try again", async () => {
    const told: Action[] = [];
    await show((action) => told.push(action));
    await act(async () => button().click());
    await act(async () => server.settle[0]!.reject(new Error("You can only change conversations you started.")));
    expect(told).toEqual([{ type: "error", message: "You can only change conversations you started." }]);
    expect(button().disabled).toBe(false);
  });

  it("reads in the person's language", async () => {
    setLocale("de");
    await show(() => {});
    expect(container.textContent).toBe("Wird nach dem laufenden Schritt gelesenSchritt stoppen und antworten");
  });
});
