import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createReach, readReachSettings, retiredTailnetShare } from "./reach.mjs";

function rig(t, { refusal = () => null, seed = () => null, check = async () => ({ state: "ready", name: "mac.tail1234.ts.net" }) } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "psv-reach-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "nested", "reach-settings.json");
  const calls = [];
  let lan = { on: false, url: null, problem: null };
  let tailnet = { on: false, origin: null, https: false, problem: null };
  const lanShare = { state: () => lan, apply: async (on) => { calls.push(["lan", on]); lan = { on, url: on ? "http://192.168.1.20:8799" : null, problem: null }; } };
  const tailnetShare = { state: () => tailnet, apply: async (route) => { calls.push(["tailnet", route]); tailnet = { on: route.on, origin: route.on ? `https://${route.name}` : null, https: route.on, problem: null }; } };
  const make = () => createReach({ file: () => file, lanShare, tailnetShare, check, refusal, seed });
  return { file, calls, make };
}

test("reads only what it wrote: anything else is off", () => {
  const off = { wifi: false, tailscale: { on: false, name: null } };
  for (const raw of [null, "x", [], {}, { wifi: "true" }, { wifi: 1, tailscale: { on: "yes" } }]) assert.deepEqual(readReachSettings(raw), off);
  assert.deepEqual(readReachSettings({ wifi: true, tailscale: { on: true, name: "mac.tail1234.ts.net" } }), { wifi: true, tailscale: { on: true, name: "mac.tail1234.ts.net" } });
  assert.deepEqual(readReachSettings({ tailscale: { on: true, name: "evil.example.com" } }).tailscale, { on: true, name: null });
});

test("both switches start off, are kept across launches, and open and close the server's doors", async (t) => {
  const r = rig(t);
  const reach = r.make();
  assert.deepEqual(reach.state(), { wifi: { on: false, url: null, problem: null }, tailscale: { on: false, origin: null, https: false, problem: null, name: null }, blocked: null });
  assert.deepEqual((await reach.setWifi(true)).wifi, { on: true, url: "http://192.168.1.20:8799", problem: null });
  assert.deepEqual((await reach.setTailscale(true)).tailscale, { on: true, origin: "https://mac.tail1234.ts.net", https: true, problem: null, name: "mac.tail1234.ts.net" });
  assert.equal(fs.statSync(r.file).mode & 0o777, 0o600);
  const again = r.make();
  assert.equal(again.wifi(), true);
  assert.deepEqual(again.tailnetRoute(), { on: true, computers: true, name: "mac.tail1234.ts.net" });
  await again.setWifi(false);
  await again.setTailscale(false);
  assert.deepEqual(readReachSettings(JSON.parse(fs.readFileSync(r.file, "utf8"))), { wifi: false, tailscale: { on: false, name: null } });
  assert.deepEqual(r.calls.at(-1), ["tailnet", { on: false, computers: false, name: null }]);
});

test("an install with no file yet starts from its seed, and a file that cannot be read from off", (t) => {
  const r = rig(t, { seed: () => ({ tailscale: { on: true, name: "mac.tail1234.ts.net" } }) });
  assert.deepEqual(r.make().tailnetRoute(), { on: true, computers: true, name: "mac.tail1234.ts.net" });
  fs.mkdirSync(path.dirname(r.file), { recursive: true });
  fs.writeFileSync(r.file, "{ not json");
  assert.equal(r.make().tailnetRoute().on, false);
});

test("a Tailscale that is not ready changes nothing and says why", async (t) => {
  const r = rig(t, { check: async () => ({ state: "signed-out" }) });
  const reach = r.make();
  assert.equal((await reach.setTailscale(true)).tailscaleProblem, "signed-out");
  assert.equal(reach.tailnetRoute().on, false);
  assert.deepEqual(r.calls, []);
  assert.equal((await reach.refreshTailscale()).tailscaleProblem, undefined);
});

test("an organization's policy refuses switching on, never switching off", async (t) => {
  const r = rig(t, { refusal: () => "Acme does not allow remote access to this computer." });
  const reach = r.make();
  await assert.rejects(reach.setWifi(true), /Acme does not allow/);
  await assert.rejects(reach.setTailscale(true), /Acme does not allow/);
  assert.equal(reach.state().blocked, "Acme does not allow remote access to this computer.");
  assert.equal((await reach.setWifi(false)).wifi.on, false);
});

test("its handlers are the desktop window's own", (t) => {
  const r = rig(t);
  const channels = [];
  r.make().install({ handle: (channel) => channels.push(channel) }, (channel, run) => run);
  assert.deepEqual(channels, ["reach:state", "reach:wifi", "reach:tailscale", "reach:refresh-tailscale"]);
});

test("carries over only the retired helper's Tailscale share for other computers", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "psv-reach-old-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(retiredTailnetShare(dir), null);
  const write = (routes) => fs.writeFileSync(path.join(dir, "companion-settings.json"), JSON.stringify({ version: 2, routes }));
  write({ wifi: { on: true }, tailscale: { on: true, name: "mac.tail1234.ts.net" } });
  assert.equal(retiredTailnetShare(dir), null);
  write({ tailscale: { on: true, computers: true, name: "mac.tail1234.ts.net" } });
  assert.deepEqual(retiredTailnetShare(dir), { tailscale: { on: true, name: "mac.tail1234.ts.net" } });
  fs.writeFileSync(path.join(dir, "companion-settings.json"), "{");
  assert.equal(retiredTailnetShare(dir), null);
});
