// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import { PASS } from "../routes/table.ts";
import type { CoreCapsConfig } from "./caps.ts";
import { createHarnessSettingsRoutes, harnessSettings } from "./settings-routes.ts";

function setup(start: CoreCapsConfig | undefined = undefined) {
  const held = { config: start, saves: 0 };
  const route = createHarnessSettingsRoutes({
    owner: (auth) => (auth as { kind: string }).kind === "loopback",
    refusal: "Only the owner can see or change the harness settings.",
    config: () => held.config,
    save: (next) => { held.config = next; held.saves += 1; },
    usedToday: () => ({ work: 1_250_000, background: 40_000 }),
  });
  const call = async (method: string, body?: unknown, auth: unknown = { kind: "loopback" }, path = "/api/harness/settings") => {
    let answer: { status: number; body: any } | undefined;
    const passed = await route({ req: {} as never, res: {} as never, url: new URL(`http://localhost${path}`), path, method, auth: auth as RequestAuth,
      json: ((_res: unknown, status: number, sent: unknown) => { answer = { status, body: sent }; }) as never, readBody: (async () => body ?? null) as never });
    return passed === PASS ? "passed" as const : answer!;
  };
  return { held, call };
}

describe("the harness's settings, every default in one place", () => {
  it("shows the defaults, what was used today, and what is fixed for every bot", async () => {
    const { call } = setup();
    expect(await call("GET")).toEqual({ status: 200, body: { settings: {
      workUnitsPerDay: 30_000_000, backgroundUnitsPerDay: 3_000_000, questionWaitMinutes: 30, learning: "auto",
      defaults: { workUnitsPerDay: 30_000_000, backgroundUnitsPerDay: 3_000_000, questionWaitMinutes: 30 },
      usedToday: { work: 1_250_000, background: 40_000 },
      fixed: { goalTurns: 60, goalHours: 6, noProgressTurns: 3, soulChangesPerDay: 1, promiseReminders: 1 },
    } } });
  });

  it("saves the three the owner may set, and keeps everything else in the section as it was", async () => {
    const { call, held } = setup({ clientEngines: "any", clientRoomUnitsPerDay: 700_000 });
    const saved = await call("PATCH", { workUnitsPerDay: 5_000_000, questionWaitMinutes: 10 });
    expect(saved).toMatchObject({ status: 200, body: { settings: { workUnitsPerDay: 5_000_000, backgroundUnitsPerDay: 3_000_000, questionWaitMinutes: 10 } } });
    expect(held.config).toEqual({ clientEngines: "any", clientRoomUnitsPerDay: 700_000, workUnitsPerDay: 5_000_000, questionWaitSeconds: 600 });
    expect(await call("PATCH", { backgroundUnitsPerDay: 0 })).toMatchObject({ status: 200, body: { settings: { backgroundUnitsPerDay: 0 } } });
    expect(held.config).toMatchObject({ backgroundUnitsPerDay: 0, workUnitsPerDay: 5_000_000 });
  });

  it("sets learning to one of its three modes and takes nothing else for it", async () => {
    const { call, held } = setup({ workUnitsPerDay: 9 });
    expect(await call("PATCH", { learning: "off" })).toMatchObject({ status: 200, body: { settings: { learning: "off", workUnitsPerDay: 9 } } });
    expect(held.config).toEqual({ workUnitsPerDay: 9, learning: "off" });
    expect(await call("GET")).toMatchObject({ body: { settings: { learning: "off" } } });
    for (const wrong of ["no", "always", false, true, 0, null]) expect(await call("PATCH", { learning: wrong })).toMatchObject({ status: 400, body: { code: "bad-mode" } });
    expect(held.config).toEqual({ workUnitsPerDay: 9, learning: "off" });
    expect(await call("PATCH", { learning: "propose" })).toMatchObject({ status: 200, body: { settings: { learning: "propose" } } });
    expect(await call("PATCH", { learning: "auto" })).toMatchObject({ status: 200, body: { settings: { learning: "auto" } } });
    expect(held.config).toEqual({ workUnitsPerDay: 9, learning: "auto" });
  });

  it.each([
    ["nothing", {}],
    ["a setting it does not have", { goalTurns: 5 }],
    ["one good and one unknown", { workUnitsPerDay: 5, soulMode: "locked" }],
    ["a negative budget", { workUnitsPerDay: -1 }],
    ["a budget that is not whole", { backgroundUnitsPerDay: 1.5 }],
    ["a budget written as text", { workUnitsPerDay: "5000" }],
    ["a wait of no time", { questionWaitMinutes: 0 }],
    ["a wait of more than a day", { questionWaitMinutes: 1_441 }],
    ["a budget beyond any use", { workUnitsPerDay: 1e13 }],
  ])("refuses %s and saves nothing", async (_what, body) => {
    const { call, held } = setup({ workUnitsPerDay: 9 });
    expect((await call("PATCH", body) as { status: number }).status).toBe(400);
    expect(held.saves).toBe(0);
    expect(held.config).toEqual({ workUnitsPerDay: 9 });
  });

  it("is the owner's alone, to read as to change, and answers nothing else", async () => {
    const { call, held } = setup();
    const member = { kind: "session", scopes: ["member"] };
    expect(await call("GET", undefined, member)).toEqual({ status: 403, body: { error: "Only the owner can see or change the harness settings." } });
    expect(await call("PATCH", { workUnitsPerDay: 1 }, member)).toMatchObject({ status: 403 });
    expect(held.saves).toBe(0);
    expect(await call("DELETE")).toBe("passed");
    expect(await call("GET", undefined, { kind: "loopback" }, "/api/harness/settings/more")).toBe("passed");
    expect(await call("GET", undefined, { kind: "loopback" }, "/api/harness")).toBe("passed");
  });

  it("reads a wait saved in seconds as whole minutes, never less than one", () => {
    expect(harnessSettings({ questionWaitSeconds: 90 }, { work: 0, background: 0 }).questionWaitMinutes).toBe(2);
    expect(harnessSettings({ questionWaitSeconds: 5 }, { work: 0, background: 0 }).questionWaitMinutes).toBe(1);
  });
});
