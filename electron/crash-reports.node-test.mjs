// Copyright (c) 2026 the Perseva authors.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { desktopFailure, FAILURE_QUEUE_MAX_BYTES, queueDesktopFailure, sendQueuedFailures } from "./crash-reports.mjs";

const queue = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "perseva-crash-")), "logs", "desktop-failures.jsonl");
const boom = (message) => {
  const error = new TypeError(message);
  error.stack = `TypeError: ${message}\n    at createWindow (/Applications/Perseva.app/Contents/Resources/app/electron/main.mjs:120:9)\n    at node:internal/timers:618:7`;
  return error;
};

describe("a failure of the desktop shell, as a report", () => {
  it("is the error's name, message and stack for the shell's own process", () => {
    assert.deepEqual(desktopFailure({ kind: "main", error: boom("win is undefined"), origin: "uncaughtException" }), {
      place: "desktop", name: "TypeError", message: "win is undefined",
      stack: ["at createWindow (/Applications/Perseva.app/Contents/Resources/app/electron/main.mjs:120:9)", "at node:internal/timers:618:7"],
    });
    assert.equal(desktopFailure({ kind: "main", error: boom("m".repeat(5_000)) }).message.length, 2_000);
  });

  it("is what kind of process went and why, for a window or a helper", () => {
    assert.deepEqual(desktopFailure({ kind: "renderer", surface: "main-window", reason: "crashed", exitCode: 11 }),
      { place: "desktop", name: "render-process-gone", message: "surface=main-window reason=crashed exitCode=11", stack: [] });
    assert.equal(desktopFailure({ kind: "child", type: "GPU", reason: "oom", exitCode: 9 }).name, "child-process-gone");
  });

  it("is nothing for a clean exit, an empty error or a shape it does not know", () => {
    assert.equal(desktopFailure({ kind: "renderer", reason: "clean-exit" }), null);
    assert.equal(desktopFailure({ kind: "main", error: {} }), null);
    assert.equal(desktopFailure({ kind: "other" }), null);
    assert.equal(desktopFailure(), null);
  });
});

describe("the queue of failures waiting for the server", () => {
  it("keeps each failure on its own line, for the owner alone, and stops when it is full", () => {
    const file = queue();
    assert.equal(queueDesktopFailure(file, { kind: "main", error: boom("first") }), true);
    assert.equal(queueDesktopFailure(file, { kind: "renderer", surface: "main-window", reason: "crashed", exitCode: 1 }), true);
    assert.equal(queueDesktopFailure(file, { kind: "renderer", reason: "clean-exit" }), false);
    const lines = fs.readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    assert.deepEqual(lines.map((line) => line.name), ["TypeError", "render-process-gone"]);
    if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    let taken = 0;
    while (queueDesktopFailure(file, { kind: "main", error: boom("x".repeat(1_500)) })) taken++;
    assert.ok(taken > 5);
    assert.ok(fs.statSync(file).size <= FAILURE_QUEUE_MAX_BYTES);
  });

  it("is sent in order and emptied once the server has taken it all", async () => {
    const file = queue();
    queueDesktopFailure(file, { kind: "main", error: boom("first") });
    queueDesktopFailure(file, { kind: "main", error: boom("second") });
    const posted = [];
    assert.equal(await sendQueuedFailures(file, async (body) => { posted.push(JSON.parse(body).message); return true; }), 2);
    assert.deepEqual(posted, ["first", "second"]);
    assert.equal(fs.existsSync(file), false);
    assert.equal(await sendQueuedFailures(file, async () => true), 0);
  });

  it("keeps what the server did not take, whether it refused or could not be reached", async () => {
    const file = queue();
    for (const message of ["first", "second", "third"]) queueDesktopFailure(file, { kind: "main", error: boom(message) });
    let calls = 0;
    assert.equal(await sendQueuedFailures(file, async () => ++calls === 1), 1);
    assert.deepEqual(fs.readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line).message), ["second", "third"]);
    assert.equal(await sendQueuedFailures(file, async () => { throw new Error("offline"); }), 0);
    assert.equal(fs.readFileSync(file, "utf8").trim().split("\n").length, 2);
  });

  it("keeps a failure that was queued while earlier ones were on their way", async () => {
    const file = queue();
    queueDesktopFailure(file, { kind: "main", error: boom("first") });
    assert.equal(await sendQueuedFailures(file, async () => { queueDesktopFailure(file, { kind: "main", error: boom("meanwhile") }); return true; }), 1);
    assert.deepEqual(fs.readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line).message), ["meanwhile"]);
  });

  it("skips a line that is not a report instead of stopping on it", async () => {
    const file = queue();
    queueDesktopFailure(file, { kind: "main", error: boom("first") });
    fs.appendFileSync(file, "not json\n");
    queueDesktopFailure(file, { kind: "main", error: boom("last") });
    const posted = [];
    await sendQueuedFailures(file, async (body) => { posted.push(JSON.parse(body).message); return true; });
    assert.deepEqual(posted, ["first", "last"]);
    assert.equal(fs.existsSync(file), false);
  });
});
