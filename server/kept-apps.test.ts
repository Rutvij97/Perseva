import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createKeptApps, KEPT_APPS_FILE } from "./kept-apps.ts";

const dirs: string[] = [];
const fresh = () => { const dir = mkdtempSync(join(tmpdir(), "psv-kept-apps-")); dirs.push(dir); return dir; };
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const ada = { id: "b1", name: "Ada", section: "Sales" };
const bob = { id: "b2", name: "Bob", section: "Support" };
const lone = { id: "b3", name: "Cy" };
const CONNECTED = ["gmail", "googleanalytics", "google_ads"];

describe("connected apps kept for chosen bots and departments", () => {
  it("an app nobody kept is every bot's, and nothing is written", () => {
    const dir = fresh();
    const kept = createKeptApps(dir);
    expect(kept.keptFrom(ada)).toEqual([]);
    expect(kept.callRefusal(ada, [{ slug: "GOOGLEANALYTICS_RUN_REPORT" }, { slug: "COMPOSIO_PROXY_EXECUTE" }], CONNECTED)).toBeUndefined();
    expect(kept.prompt(ada)).toBe("");
    expect(existsSync(join(dir, KEPT_APPS_FILE))).toBe(false);
  });

  it("a kept app runs for its bots and its department's bots, and for no other", () => {
    const kept = createKeptApps(fresh());
    kept.set("googleanalytics", { bots: ["b3"], teams: [" Sales "] });
    const call = [{ slug: "GOOGLEANALYTICS_RUN_REPORT" }];
    expect(kept.callRefusal(ada, call, CONNECTED)).toBeUndefined();
    expect(kept.callRefusal(lone, call, CONNECTED)).toBeUndefined();
    expect(kept.callRefusal(bob, call, CONNECTED)).toContain("googleanalytics is kept for other bots");
    expect(kept.callRefusal({ ...ada, section: "Support" }, call, CONNECTED)).toContain("Ada cannot use it");
    expect(kept.callRefusal(bob, [{ slug: "GMAIL_SEND_EMAIL" }], CONNECTED)).toBeUndefined();
    expect(kept.prompt(bob)).toContain("googleanalytics");
    expect(kept.prompt(ada)).toBe("");
  });

  it("an app with an underscore in its name is told from a shorter one, in a batch and whatever the catalogue returned", () => {
    const kept = createKeptApps(fresh());
    kept.set("google_ads", { bots: ["b1"], teams: [] });
    expect(kept.callRefusal(bob, [{ slug: "GMAIL_FETCH_EMAILS" }, { slug: "GOOGLE_ADS_GET_CAMPAIGNS" }], CONNECTED)).toContain("google_ads");
    expect(kept.callRefusal(bob, [{ slug: "GOOGLE_ADS_GET_CAMPAIGNS" }], [])).toContain("google_ads");
    expect(kept.callRefusal(bob, [{ slug: "GOOGLEANALYTICS_RUN_REPORT" }], [])).toBeUndefined();
  });

  it("a bot kept out of any app cannot run code against the connected apps; a bot kept out of none still can", () => {
    const kept = createKeptApps(fresh());
    kept.set("gmail", { bots: ["b1"], teams: [] });
    expect(kept.callRefusal(bob, [{ slug: "COMPOSIO_PROXY_EXECUTE" }], CONNECTED)).toContain("runs code");
    expect(kept.callRefusal(ada, [{ slug: "COMPOSIO_PROXY_EXECUTE" }], CONNECTED)).toBeUndefined();
  });

  it("follows a department's new name, forgets what is gone, and stays kept when nobody is left", () => {
    const dir = fresh();
    const kept = createKeptApps(dir);
    kept.set("gmail", { bots: ["b2"], teams: ["Sales"] });
    kept.follow({ team: "Sales", to: "Revenue" });
    expect(kept.keptFrom(ada)).toEqual(["gmail"]);
    expect(kept.keptFrom({ ...ada, section: "Revenue" })).toEqual([]);
    kept.follow({ team: "Revenue" });
    kept.follow({ bot: "b2" });
    expect(kept.all()).toEqual({ gmail: { bots: [], teams: [] } });
    expect(createKeptApps(dir).keptFrom(bob)).toEqual(["gmail"]);
    kept.set("gmail", null);
    expect(createKeptApps(dir).keptFrom(bob)).toEqual([]);
  });

  it("a record that cannot be read runs no app call for any bot, is kept beside itself, and is mended by setting it again", () => {
    const dir = fresh();
    writeFileSync(join(dir, KEPT_APPS_FILE), "{ not json");
    const kept = createKeptApps(dir);
    expect(kept.callRefusal(ada, [{ slug: "GMAIL_FETCH_EMAILS" }], CONNECTED)).toContain("could not be read");
    expect(kept.callRefusal(ada, [], CONNECTED)).toBeUndefined();
    expect(readFileSync(join(dir, `${KEPT_APPS_FILE}.unreadable`), "utf8")).toBe("{ not json");
    kept.set("gmail", { bots: ["b1"], teams: [] });
    expect(kept.callRefusal(ada, [{ slug: "GMAIL_FETCH_EMAILS" }], CONNECTED)).toBeUndefined();
  });
});
