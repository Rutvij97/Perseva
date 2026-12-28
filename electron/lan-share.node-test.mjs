import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import { createLanShare } from "./lan-share.mjs";

function serverProcess(share, answer = (on) => ({ on, url: on ? "http://192.168.1.20:8799" : null, listening: on ? ["192.168.1.20"] : [], error: null })) {
  const proc = new EventEmitter();
  proc.sent = [];
  proc.postMessage = (message) => {
    proc.sent.push(message);
    queueMicrotask(() => share.receive({ type: "perseva:lan-share-state", ...answer(message.on) }));
  };
  return proc;
}

test("stays off until the person switches it on, then shows where the server answers", async () => {
  const share = createLanShare();
  assert.deepEqual(await share.apply(true), { on: false, url: null, problem: null });
  const proc = serverProcess(share);
  assert.deepEqual(await share.attach(proc, false), { on: false, url: null, problem: null });
  assert.deepEqual(await share.apply(true), { on: true, url: "http://192.168.1.20:8799", problem: null });
  assert.deepEqual(proc.sent, [{ type: "perseva:lan-share", on: false }, { type: "perseva:lan-share", on: true }]);
  assert.deepEqual(await share.apply(false), { on: false, url: null, problem: null });
});

test("an organization's policy keeps it shut, and a change in the policy is followed", async () => {
  let allowed = false;
  const share = createLanShare({ allowed: () => allowed });
  const proc = serverProcess(share);
  assert.equal((await share.attach(proc, true)).on, false);
  allowed = true;
  assert.equal((await share.recheck()).on, true);
  allowed = false;
  assert.equal((await share.recheck()).on, false);
});

test("says why nothing listens, and forgets a server process that exited", async () => {
  const share = createLanShare();
  const proc = serverProcess(share, (on) => ({ on, url: null, listening: [], error: on ? "this computer has no address on a home or office network" : null }));
  assert.deepEqual(await share.attach(proc, true), { on: true, url: null, problem: "this computer has no address on a home or office network" });
  proc.emit("exit");
  assert.deepEqual(share.state(), { on: false, url: null, problem: null });
  assert.deepEqual(await share.apply(true), { on: false, url: null, problem: null });
});

test("a silent server does not hold the switch up, and other messages are not its own", async () => {
  const share = createLanShare({ timeoutMs: 5 });
  const proc = new EventEmitter();
  proc.postMessage = () => {};
  assert.deepEqual(await share.attach(proc, true), { on: false, url: null, problem: null });
  assert.equal(share.receive({ type: "perseva:tailnet-share-state" }), false);
});
