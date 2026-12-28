// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ErrorReportsView } from "@/lib/harness";

const server = vi.hoisted(() => ({ view: null as unknown, refuse: false, saved: [] as boolean[], failSave: false }));
vi.mock("@/lib/harness", async (original) => ({ ...await original<typeof import("@/lib/harness")>(),
  errorReportsApi: {
    read: async () => { if (server.refuse) throw new Error("Only the owner can see this."); return server.view; },
    setSending: async (sending: boolean) => { if (server.failSave) throw new Error("offline"); server.saved.push(sending); return { ...(server.view as object), sending, chose: true }; },
    clear: async () => server.view,
  } }));
import { ErrorReportsNotice } from "./ErrorReportsNotice";

const told = (more: Partial<ErrorReportsView> = {}): ErrorReportsView => ({ sending: true, chose: false, hasReceiver: true, reports: [], ...more });
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(server, { view: told(), refuse: false, saved: [], failSave: false });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const show = async (hold = false) => { await act(async () => { root.render(createElement(ErrorReportsNotice, { hold })); }); await settle(); };
const card = () => document.querySelector<HTMLElement>('[data-notice="error-reports"]');
const button = (label: string) => [...document.querySelectorAll("button")].find((item) => item.textContent === label);
const click = async (target: Element | null | undefined) => { expect(target).toBeTruthy(); await act(async () => { (target as HTMLElement).click(); }); await settle(); };

describe("the first word about error reports", () => {
  it("tells the owner they are on, what is sent and what never is, and where to change it", async () => {
    await show();
    expect(card()?.textContent).toContain("Error reports are on");
    expect(card()?.textContent).toContain("what kind of error it was and where in the app's code");
    expect(card()?.textContent).toContain("Never a conversation, a file or a key");
    expect(card()?.textContent).toContain("typing @devs carries your email address");
    expect(card()?.textContent).toContain("Settings, under Harness");
    expect(button("Keep on")).toBeTruthy();
    expect(button("Switch off")).toBeTruthy();
  });

  it("keeps them on and is not shown again", async () => {
    await show();
    await click(button("Keep on"));
    expect(server.saved).toEqual([true]);
    expect(card()).toBeNull();
  });

  it("switches them off when asked", async () => {
    await show();
    await click(button("Switch off"));
    expect(server.saved).toEqual([false]);
    expect(card()).toBeNull();
  });

  it("takes closing it as having been told, and leaves them as they were", async () => {
    await show();
    await click(document.querySelector('button[aria-label="Dismiss for good"]'));
    expect(server.saved).toEqual([true]);
    expect(card()).toBeNull();
  });

  it("stays, and says so, when the choice could not be saved", async () => {
    server.failSave = true;
    await show();
    await click(button("Switch off"));
    expect(card()?.querySelector('[role="alert"]')?.textContent).toBe("That was not saved. Try again.");
    server.failSave = false;
    await click(button("Switch off"));
    expect(server.saved).toEqual([false]);
    expect(card()).toBeNull();
  });

  it("is not shown to someone who has decided, where nothing is sent, to anyone but the owner, or while something else has the screen", async () => {
    for (const view of [told({ chose: true }), told({ sending: false }), told({ hasReceiver: false })]) {
      server.view = view;
      await show();
      expect(card(), JSON.stringify(view)).toBeNull();
      await act(async () => root.unmount());
      root = createRoot(container);
    }
    server.view = told();
    server.refuse = true;
    await show();
    expect(card()).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(container);
    server.refuse = false;
    await show(true);
    expect(card()).toBeNull();
  });
});
