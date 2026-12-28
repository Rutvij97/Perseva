import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createKeptApps } from "../kept-apps.ts";
import { createKeptAppsRoutes } from "./kept-apps.ts";
import { PASS } from "./table.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function routes() {
  const dir = mkdtempSync(join(tmpdir(), "psv-kept-routes-")); dirs.push(dir);
  const keptApps = createKeptApps(dir);
  const handler = createKeptAppsRoutes({ keptApps });
  const ask = async (method: string, path: string, body?: unknown, scopes: string[] = ["admin"], type = "application/json") => {
    let answer: { status: number; body: unknown } | typeof PASS = PASS;
    const result = await handler({
      req: { headers: { "content-type": type } }, res: { setHeader() {} }, path, method, auth: { scopes },
      json: (_res: unknown, status: number, sent: unknown) => { answer = { status, body: sent }; }, readBody: async () => body,
    } as never);
    return result === PASS ? PASS : answer;
  };
  return { keptApps, ask };
}

describe("who can use a connected app", () => {
  it("is set and read by the owner or an admin only", async () => {
    const { keptApps, ask } = routes();
    expect(await ask("GET", "/api/connectors")).toBe(PASS);
    expect(await ask("GET", "/api/connectors/users", undefined, ["chat"])).toMatchObject({ status: 403 });
    expect(await ask("POST", "/api/connectors/users", { slug: "googleanalytics", only: { bots: ["b1"], teams: ["Sales"] } }, ["chat"])).toMatchObject({ status: 403 });
    expect(keptApps.all()).toEqual({});
    expect(await ask("POST", "/api/connectors/users", { slug: "googleanalytics", only: { bots: ["b1"], teams: ["Sales"] } })).toMatchObject({ status: 200, body: { apps: { googleanalytics: { bots: ["b1"], teams: ["Sales"] } } } });
    expect(await ask("GET", "/api/connectors/users")).toMatchObject({ status: 200, body: { apps: { googleanalytics: { bots: ["b1"], teams: ["Sales"] } } } });
    expect(await ask("POST", "/api/connectors/users", { slug: "googleanalytics", only: null })).toMatchObject({ status: 200, body: { apps: {} } });
  });

  it("saves nothing over a list that changed since the sender read it", async () => {
    const { keptApps, ask } = routes();
    const first = { bots: ["b1"], teams: ["Sales"] };
    expect(await ask("POST", "/api/connectors/users", { slug: "googleanalytics", only: first, was: null })).toMatchObject({ status: 200 });
    // Another admin's dialog, opened before that save, still believes the app was every bot's.
    expect(await ask("POST", "/api/connectors/users", { slug: "googleanalytics", only: { bots: ["b1", "b2"], teams: [] }, was: null })).toMatchObject({ status: 409 });
    expect(keptApps.all()).toEqual({ googleanalytics: first });
    expect(await ask("POST", "/api/connectors/users", { slug: "googleanalytics", only: null, was: { bots: ["b1"], teams: [" Sales "] } })).toMatchObject({ status: 200, body: { apps: {} } });
  });

  it("takes only JSON of the right shape, so a form on another page changes nothing", async () => {
    const { keptApps, ask } = routes();
    expect(await ask("POST", "/api/connectors/users", { slug: "gmail", only: null }, ["admin"], "text/plain")).toMatchObject({ status: 415 });
    for (const bad of [{ slug: "../x", only: null }, { slug: "gmail" }, { slug: "gmail", only: { bots: ["b 1"], teams: [] } }, { slug: "gmail", only: { bots: [], teams: [], extra: 1 } }]) {
      expect(await ask("POST", "/api/connectors/users", bad)).toMatchObject({ status: 400 });
    }
    expect(await ask("DELETE", "/api/connectors/users")).toMatchObject({ status: 405 });
    expect(keptApps.all()).toEqual({});
  });
});
