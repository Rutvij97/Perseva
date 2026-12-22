// Copyright (c) 2026 the Perseva authors.
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { edition, NO_HOSTED_CLOUD } from "./edition.mjs";

describe("this edition of the desktop app", () => {
  it("has no hosted Cloud", () => {
    expect(edition.hostedCloud).toBe(false);
    expect(Object.isFrozen(edition)).toBe(true);
  });

  it("makes no account client for a hosted Cloud, in the main process or anywhere in the shell", () => {
    const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
    expect(main).not.toMatch(/cloud-account\.mjs|createCloudAccountClient|ensureCloudAccount|accounts-main\.mjs/);
    for (const gone of ["cloud-account.mjs", "cloud-accounts.mjs", "accounts-main.mjs", "cloud-signin.mjs"]) expect(existsSync(new URL(`./${gone}`, import.meta.url)), gone).toBe(false);
    expect(NO_HOSTED_CLOUD).toBe("This edition has no hosted Cloud.");
  });

  const CLOUD_BRIDGES = ["cloudAccount", "cloudSendPage", "cloudAdd", "accounts", "accountSheet"];
  const LOCAL = "http://127.0.0.1:8979";
  function pageBridge(origin, argv) {
    let bridge = {};
    vm.runInNewContext(readFileSync(new URL("./preload.cjs", import.meta.url), "utf8"), {
      process: { platform: "darwin", argv: [`--omb-local-origin=${LOCAL}`, "--omb-company-desktop=1", ...argv] },
      location: { origin }, navigator: { userActivation: { isActive: true } }, TextEncoder, localStorage: { getItem: () => null },
      require: () => ({ webUtils: {}, contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
        ipcRenderer: { on() {}, removeListener() {}, send() {}, sendSync: () => undefined, invoke: async () => undefined } }),
    });
    return bridge;
  }

  it("hands no page of the packaged app any of the Cloud's bridges, so none of its screens can be reached", () => {
    for (const origin of [LOCAL, "https://bots.example.test"]) {
      const page = pageBridge(origin, []);
      for (const name of CLOUD_BRIDGES) expect(page[name], `${name} on ${origin}`).toBeUndefined();
    }
    const local = pageBridge(LOCAL, []);
    for (const kept of ["organization", "companyBackups", "desktopNotices", "workspaces"]) expect(local[kept], kept).toBeDefined();
  });

  it("offers no hosted Cloud in its menus", () => {
    const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
    expect(main).not.toContain("onAddCloud");
  });
});
