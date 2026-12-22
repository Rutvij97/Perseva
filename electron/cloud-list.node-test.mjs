import assert from "node:assert/strict";
import test from "node:test";

import { homeLook } from "./cloud-list.mjs";
import environments from "./environments.cjs";

const HOME = "https://omb-u-1a2b3c4d5e6f.fly.dev", CLIENT_A = "https://omb-c-a.fly.dev", CLIENT_B = "https://omb-c-b.fly.dev", TEAM = "https://omb-t-acme.fly.dev";
const cloud = (over = {}) => ({ id: "c-a", name: "Client A", color: "green", role: "owner", tier: "pro", runsOn: "cloud", status: "ready", origin: CLIENT_A,
  teamId: null, seats: null, renewsAt: null, cancelAtPeriodEnd: false, primary: false, ...over });

test("each other own Cloud is one saved place, named and coloured by the Admin; one hand-saved at its address becomes it; My Cloud's and a team's never do", () => {
  const home = { id: "home", kind: "remote", name: "Studio", origin: HOME, home: true, color: "purple" };
  const team = { id: "team", kind: "remote", name: "Acme", origin: TEAM, team: { id: "team-acme", role: "member" } };
  const typed = { id: "typed", kind: "remote", name: "omb-c-b.fly.dev", origin: CLIENT_B, microphone: true };
  let ids = 0;
  const state = { environments: [home, team, typed], activeId: "home" };
  const next = environments.reconcileOwnClouds(state, [
    { id: "c-a", role: "owner", name: "Client A", color: "teal", origin: CLIENT_A },
    { id: "c-b", role: "owner", name: "Client B", color: null, origin: CLIENT_B },
    { id: "c-x", role: "owner", name: "Not mine", color: "red", origin: HOME },
    { id: "c-y", role: "owner", name: "Not a team's", color: "red", origin: TEAM },
  ], () => `new-${++ids}`, HOME);
  assert.deepEqual(next.environments, [home, team,
    { id: "typed", kind: "remote", name: "Client B", origin: CLIENT_B, microphone: true, cloud: { id: "c-b", role: "owner" } },
    { id: "new-1", kind: "remote", origin: CLIENT_A, name: "Client A", color: "teal", cloud: { id: "c-a", role: "owner" } }]);
  assert.equal(environments.reconcileOwnClouds(next, [
    { id: "c-a", role: "owner", name: "Client A", color: "teal", origin: CLIENT_A }, { id: "c-b", role: "owner", name: "Client B", color: null, origin: CLIENT_B },
  ], () => "unused", HOME), next, "the same list again changes nothing");
  assert.equal(environments.reconcileOwnClouds(next, null, () => "unused", HOME), next, "an Admin without the list changes nothing");
  const renamed = environments.reconcileOwnClouds({ ...next, activeId: "new-1" }, [{ id: "c-a", role: "owner", name: "Acme Client", color: "red", origin: CLIENT_A }], () => "unused", HOME);
  assert.deepEqual(renamed.environments.map(entry => [entry.name, entry.color ?? null]), [["Studio", "purple"], ["Acme", null], ["Acme Client", "red"]], "Client B is gone; Client A follows the Admin");
  assert.equal(renamed.activeId, "new-1");
  const gone = environments.reconcileOwnClouds(renamed, [], () => "unused", HOME);
  assert.equal(gone.activeId, "home", "the Cloud on screen is gone: My Cloud again");
  const parsed = environments.parseEnvironments(environments.serializeEnvironments(next));
  assert.deepEqual(parsed.environments.find(entry => entry.id === "new-1").cloud, { id: "c-a", role: "owner" }, "kept across launches");
  assert.equal(environments.parseEnvironments({ version: 2, environments: [{ ...home, cloud: { id: "c-a", role: "owner" } }], activeId: "home" }).environments[0].cloud, undefined, "My Cloud's entry is never another Cloud's");
});

test("the switcher lists another own Cloud like a team's: no Forget, the window titled by its name", () => {
  const entry = { id: "a", kind: "remote", name: "Client A", origin: CLIENT_A, cloud: { id: "c-a", role: "owner" } };
  const state = { environments: [{ id: "home", kind: "remote", name: "My Cloud", origin: HOME, home: true }, entry], activeId: "a" };
  const menu = environments.workspaceMenuTemplate(state, { onSwitch() {}, onConnect() {}, onForget() {}, homeOrigin: HOME });
  assert.deepEqual(menu.map(item => item.id), ["workspace-home", "workspace-a"]);
  const before = environments.workspaceMenuTemplate(state, { onSwitch() {}, onConnect() {}, onForget() {} });
  assert.equal(before.some(item => item.id === "workspace-forget"), false);
  assert.equal(environments.workspaceWindowTitle(state, null, HOME), "Perseva — Client A");
});

test("the saved place of My Cloud takes the name and colour the Admin lists it under", () => {
  const now = "https://omb-u-new.fly.dev";
  const at = (clouds) => ({ status: "connected", machine: { status: "ready", origin: now }, clouds });
  assert.deepEqual(homeLook(at([cloud({ id: "c-new", name: "Anagama", color: "rose", origin: now, primary: true })])), { name: "Anagama", color: "red" });
  assert.equal(homeLook(at([cloud({ id: "c-new", name: "Anagama", origin: now, primary: true, role: "member" })])), null, "only the person's own");
  assert.equal(homeLook(at(undefined)), null);
  assert.equal(homeLook({ status: "signed-out" }), null);
});
