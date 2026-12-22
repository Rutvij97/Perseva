import { afterEach, describe, expect, it, vi } from "vitest";

import * as composio from "./composio.ts";
import type { AppConfig } from "./config.ts";

let backend = 0;
/** Whether a reader that must not act on a partial list would have to refuse: the inventory failed or did not finish. */
const unverified = (cfg: AppConfig = {}) => composio.connectedServicesInventory(cfg).then((inventory) => !inventory.complete, () => true);

afterEach(() => {
  composio.setManagedBrokerAccess(null);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("broker inventory completeness", () => {
  it.each(["unavailable", "incomplete", "malformed"])("keeps display and bridge slugs but reads as unverified after an %s refresh", async (failure) => {
    composio.setManagedBrokerAccess({ url: `https://broker.test/${++backend}`, token: "a".repeat(64) });
    let broken = false;
    vi.stubGlobal("fetch", async () => {
      if (broken && failure === "unavailable") throw new Error("synthetic inventory timeout");
      if (broken && failure === "malformed") return Response.json({});
      return Response.json({ services: { slack: { connected: true } }, complete: !(broken && failure === "incomplete") });
    });
    const context = { harnessUrl: "http://127.0.0.1:1", commsToken: "fixture", botId: "bot", threadId: "room", connectorTools: { slack: { tools: "*" as const } } };
    const initialBridge = await composio.mcpIntegration({}, context);
    await expect(composio.connectedServiceSlugs({})).resolves.toEqual(["slack"]);
    await expect(unverified()).resolves.toBe(false);
    broken = true;
    // A fresh display cache cannot prove what is connected now.
    await expect(unverified()).resolves.toBe(true);
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
    try {
      await expect(composio.connectedServiceSlugs({})).resolves.toEqual(["slack"]);
      expect(await composio.mcpIntegration({}, context)).toEqual(initialBridge);
      await expect(unverified()).resolves.toBe(true);
      broken = false;
      await expect(unverified()).resolves.toBe(false);
    } finally {
      now.mockRestore();
    }
  });

  it("reads a broker that sends no complete field as complete, and an explicit false as unverified", async () => {
    composio.setManagedBrokerAccess({ url: `https://broker.test/${++backend}`, token: "a".repeat(64) });
    let body: Record<string, unknown> = { configured: true, services: {} };
    vi.stubGlobal("fetch", async () => Response.json(body));

    await expect(composio.connectedServicesInventory({})).resolves.toEqual({ services: {}, complete: true });
    await expect(unverified()).resolves.toBe(false);

    body = { configured: true, services: {}, complete: false };
    await expect(composio.connectedServicesInventory({})).resolves.toEqual({ services: {}, complete: false });
    await expect(unverified()).resolves.toBe(true);

    body = { configured: true, services: {}, complete: true };
    await expect(composio.connectedServicesInventory({})).resolves.toEqual({ services: {}, complete: true });
    await expect(unverified()).resolves.toBe(false);
    await expect(composio.connectedServiceSlugs({})).resolves.toEqual([]);
  });
});

describe.each(["connected_accounts", "toolkits"])("self-hosted %s inventory", (walker) => {
  it.each(["repeated cursor", "cursor cycle", "page cap", "missing items", "invalid items", "missing item identity",
    "missing account id", "invalid account id", "missing slug", "empty slug", "invalid slug",
    ...(walker === "toolkits" ? ["missing selected account", "missing selected id", "invalid selected id"] : [])])(
    "reads as unverified on %s and recovers on the same backend", async (failure) => {
      const cfg: AppConfig = { composio: { apiKey: `ak_inventory_${++backend}`, userId: "fixture", sessionId: "trs_inventory" } };
      vi.stubEnv("OMB_COMPOSIO_API", "http://127.0.0.1:9876/api/v3.1");
      let broken = true;
      vi.stubGlobal("fetch", async (input: string | URL | Request) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/auth_configs")) return Response.json({ items: [] });
        if (url.pathname.endsWith("/tool_router/session/trs_inventory")) return Response.json({
          session_id: "trs_inventory", mcp: { type: "http", url: "http://127.0.0.1:9876/mcp" },
          config: { user_id: "fixture", multi_account: { enable: true } },
        });
        if (url.pathname.endsWith("/connected_accounts") || url.pathname.endsWith("/toolkits")) {
          if (broken && url.pathname.endsWith(`/${walker}`)) {
            const malformed: Record<string, unknown> = walker === "connected_accounts" ? {
              "missing item identity": {}, "missing account id": { toolkit: { slug: "gmail" } },
              "invalid account id": { id: "bad id", toolkit: { slug: "gmail" } },
              "missing slug": { id: "ca_gmail", toolkit: {} },
              "empty slug": { id: "ca_gmail", toolkit: { slug: "" } },
              "invalid slug": { id: "ca_gmail", toolkit: { slug: " " } },
            } : {
              "missing item identity": {}, "missing slug": { is_no_auth: true },
              "empty slug": { slug: "", is_no_auth: true }, "invalid slug": { slug: " ", is_no_auth: true },
              "missing selected account": { slug: "gmail" },
              "missing selected id": { slug: "gmail", connected_account: {} },
              "invalid selected id": { slug: "gmail", connected_account: { id: "bad id" } },
              "missing account id": { slug: "gmail", connected_account: null },
              "invalid account id": { slug: "gmail", is_no_auth: true, connected_account: { id: "bad id" } },
            };
            if (Object.hasOwn(malformed, failure)) return Response.json({ items: [malformed[failure]] });
            const cursor = url.searchParams.get("cursor");
            if (failure === "missing items") return Response.json({});
            if (failure === "invalid items") return Response.json({ items: {} });
            const next = failure === "page cap" ? `${Number(cursor ?? 0) + 1}`
              : failure === "cursor cycle" && cursor === "a" ? "b" : "a";
            return Response.json({ items: [], next_cursor: next });
          }
          return Response.json({ items: [] });
        }
        throw new Error(`Unexpected inventory request: ${url}`);
      });
      await expect(unverified(cfg)).resolves.toBe(true);
      broken = false;
      await expect(unverified(cfg)).resolves.toBe(false);
      await expect(composio.connectedServiceSlugs(cfg)).resolves.toEqual([]);
    },
  );
});
