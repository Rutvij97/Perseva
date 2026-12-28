// Copyright (c) 2026 the Perseva authors.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { JOB_LOG_MAX_BYTES, JOB_OFFER_MS, JOBS_RUNNING_MAX, jobFiles, jobLine, type Job } from "../../core/jobs/job.ts";
import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { createJobs, nodeJobPorts, type JobPorts } from "./jobs.ts";

/** A machine made of a map: files the bot's shell would have written, and processes that are alive. */
function world(fs = memoryFs(), clock = manualClock()) {
  const files = new Map<string, string>();
  const alive = new Map<number, string>();
  const killed: number[] = [];
  const ended: { job: Job; report: string }[] = [];
  const timers: (() => void)[] = [];
  let n = 0;
  const ports: JobPorts = {
    mkdir: () => {},
    read: (path) => files.get(path) ?? null,
    tail: (path, chars) => (files.has(path) ? { text: files.get(path)!.slice(-chars), bytes: path.endsWith("big.log") ? JOB_LOG_MAX_BYTES + 1 : files.get(path)!.length } : null),
    remove: (path) => void files.delete(path),
    alive: (pid) => alive.has(pid),
    commandOf: (pid) => alive.get(pid) ?? "",
    killTree: (pid) => { killed.push(pid); alive.delete(pid); },
  };
  const make = () => createJobs({ fs, clock, newId: () => `job-${++n}`, statePath: "/data/core/jobs.json", ports, schedule: (run) => void timers.push(run), ended: (job, report) => void ended.push({ job: { ...job }, report }) });
  const jobs = make();
  const offer = (command = "npm test", more: { botId?: string; conversationId?: string; timeoutS?: number; cwd?: string } = {}) => {
    const out = jobs.offer({ botId: "b1", conversationId: "t1", command, folder: "/work", ...more });
    if (!out.ok) throw new Error(out.message);
    return out.job;
  };
  /** What the bot's shell does when it runs the line: a process whose command line carries the line, and its pid file. */
  const started = (job: Job, pid: number) => { alive.set(pid, `/bin/zsh -c ${jobLine(job)}`); files.set(jobFiles(job.folder, job.id).pid, `${pid}\n`); };
  const exits = (job: Job, code: number, output = "") => { files.set(jobFiles(job.folder, job.id).exit, `${code}\n`); files.set(jobFiles(job.folder, job.id).log, output); for (const [pid, line] of alive) if (line.includes(job.id)) alive.delete(pid); };
  return { jobs, make, offer, started, exits, files, alive, killed, ended, timers, clock, fs };
}

describe("a command the bot leaves running", () => {
  it("is offered, seen to start when its process id is written, and ended with its exit code and last output", () => {
    const w = world();
    const job = w.offer();
    expect(job).toMatchObject({ id: "job-1", status: "offered", command: "npm test", timeoutS: 1800 });
    w.jobs.tick();
    expect(w.jobs.get("t1", job.id)!.status).toBe("offered");
    w.started(job, 4_100);
    w.jobs.tick();
    expect(w.jobs.running("t1").map((one) => one.id)).toEqual([job.id]);
    expect(w.ended).toEqual([]);
    w.clock.advance(90_000);
    w.exits(job, 0, "14 passed\n");
    w.jobs.tick();
    expect(w.ended).toHaveLength(1);
    expect(w.ended[0]!.job).toMatchObject({ status: "finished", exitCode: 0 });
    expect(w.ended[0]!.report).toBe("Job job-1 (npm test) finished (exit code 0) after 2 min.\nLast output:\n14 passed");
    expect(w.jobs.running("t1")).toEqual([]);
    // The small files are tidied; the log stays for the bot to read.
    expect([...w.files.keys()]).toEqual(["/work/.perseva-jobs/job-1.log"]);
    w.jobs.tick();
    expect(w.ended).toHaveLength(1);
  });

  it("keeps the output of the last twelve it ended and lets go of the output of older ones", () => {
    const w = world();
    for (let n = 1; n <= 14; n++) {
      const job = w.offer(`echo ${n}`);
      w.started(job, 5_000 + n);
      w.jobs.tick();
      w.exits(job, 0, `out ${n}\n`);
      w.jobs.tick();
    }
    expect([...w.files.keys()].sort()).toEqual(Array.from({ length: 12 }, (_, n) => `/work/.perseva-jobs/job-${n + 3}.log`).sort());
    expect(w.jobs.get("t1", "job-1")).toBeUndefined();
    expect(w.jobs.get("t1", "job-14")).toMatchObject({ status: "finished" });
  });

  it("ends as failed with the code the command gave, and takes a code it cannot read as a failure", () => {
    const w = world();
    const a = w.offer("make all"), b = w.offer("make docs");
    w.started(a, 11); w.started(b, 12);
    w.jobs.tick();
    w.exits(a, 2, "error: no rule");
    w.files.set(jobFiles("/work", b.id).exit, "garbage");
    w.jobs.tick();
    expect(w.ended.map((one) => [one.job.id, one.job.status, one.job.exitCode])).toEqual([[a.id, "finished", 2], [b.id, "finished", 1]]);
    expect(w.ended[0]!.report).toContain("failed (exit code 2)");
  });

  it("a command so quick that it ended before anyone looked is still ended properly", () => {
    const w = world();
    const job = w.offer("true");
    w.started(job, 21);
    w.exits(job, 0);
    w.jobs.tick();
    expect(w.ended[0]!.job).toMatchObject({ status: "finished", exitCode: 0 });
  });

  it("is given up as lost when its process is gone and no exit code came, but not on the first look", () => {
    const w = world();
    const job = w.offer();
    w.started(job, 31);
    w.jobs.tick();
    w.alive.delete(31);
    w.jobs.tick(); w.jobs.tick();
    expect(w.ended).toEqual([]);
    w.jobs.tick();
    expect(w.ended[0]!.job.status).toBe("lost");
    expect(w.ended[0]!.report).toContain("its outcome is unknown");
  });

  it("is stopped at its time limit, and when its output runs away", () => {
    const w = world();
    const slow = w.offer("sleep 9999", { timeoutS: 60 });
    w.started(slow, 41);
    w.jobs.tick();
    w.clock.advance(59_000);
    w.jobs.tick();
    expect(w.ended).toEqual([]);
    w.clock.advance(1_000);
    w.jobs.tick();
    expect(w.killed).toEqual([41]);
    expect(w.ended[0]!.job.status).toBe("timed_out");

    // A process that cannot be shown to be the job's for a moment is not called stopped while it runs on.
    const unsure = world();
    const held = unsure.offer("sleep 9999", { timeoutS: 60 });
    unsure.started(held, 43);
    unsure.jobs.tick();
    const line = unsure.alive.get(43)!;
    unsure.alive.set(43, "");
    unsure.clock.advance(60_000);
    unsure.jobs.tick();
    expect([unsure.killed, unsure.ended]).toEqual([[], []]);
    unsure.alive.set(43, line);
    unsure.jobs.tick();
    expect(unsure.killed).toEqual([43]);
    expect(unsure.ended[0]!.job.status).toBe("timed_out");

    // However long it cannot be stopped, it is never called ended while it runs: it stays watched until it can be.
    const stuck = world();
    const kept = stuck.offer("sleep 9999", { timeoutS: 60 });
    stuck.started(kept, 47);
    stuck.jobs.tick();
    const own = stuck.alive.get(47)!;
    stuck.alive.set(47, "");
    stuck.clock.advance(60_000);
    for (let look = 0; look < 6; look++) stuck.jobs.tick();
    expect([stuck.killed, stuck.ended]).toEqual([[], []]);
    stuck.alive.set(47, own);
    stuck.jobs.tick();
    expect(stuck.killed).toEqual([47]);
    expect(stuck.ended[0]!.job.status).toBe("timed_out");

    const loud = world();
    const job = loud.jobs.offer({ botId: "b1", conversationId: "t1", command: "yes", folder: "/big" });
    if (!job.ok) throw new Error(job.message);
    loud.started(job.job, 51);
    loud.files.set("/big/.perseva-jobs/job-1.log", "y\n");
    loud.files.set("/big/.perseva-jobs/big.log", "");
    loud.jobs.tick();
    expect(loud.ended).toEqual([]);
  });

  it("an offer the bot never ran is forgotten, and wakes nobody", () => {
    const w = world();
    const job = w.offer();
    w.clock.advance(JOB_OFFER_MS - 1);
    w.jobs.tick();
    expect(w.jobs.get("t1", job.id)).toBeDefined();
    w.clock.advance(1);
    w.jobs.tick();
    expect(w.jobs.get("t1", job.id)).toBeUndefined();
    expect(w.ended).toEqual([]);
  });

  it("refuses what is not one command, a bad time limit or folder, and a fifth job for one bot", () => {
    const w = world();
    expect(w.jobs.offer({ botId: "b1", conversationId: "t1", command: "a && b", folder: "/work" })).toMatchObject({ ok: false, message: expect.stringContaining("one command") });
    for (const timeoutS of [0, -5, 1.5, 999_999]) expect(w.jobs.offer({ botId: "b1", conversationId: "t1", command: "make", folder: "/work", timeoutS }), String(timeoutS)).toMatchObject({ ok: false });
    for (const cwd of ["web", "/work/a\nb"]) expect(w.jobs.offer({ botId: "b1", conversationId: "t1", command: "make", folder: "/work", cwd }), cwd).toMatchObject({ ok: false, message: "cwd is the full path of a folder." });
    for (let i = 0; i < JOBS_RUNNING_MAX; i++) w.offer(`make part${i}`, { conversationId: `t${i}` });
    expect(w.jobs.offer({ botId: "b1", conversationId: "t9", command: "make more", folder: "/work" })).toMatchObject({ ok: false, message: expect.stringContaining("the most there can be") });
    // Another bot's jobs do not count against this one.
    expect(w.jobs.offer({ botId: "b2", conversationId: "t9", command: "make more", folder: "/work" }).ok).toBe(true);
  });

  it("belongs to its conversation: another one cannot see it", () => {
    const w = world();
    const job = w.offer();
    expect(w.jobs.get("t2", job.id)).toBeUndefined();
    expect(w.jobs.list("t2")).toEqual([]);
    expect(w.jobs.list("t1")).toHaveLength(1);
  });
});

describe("stopping a job", () => {
  it("ends the process and everything it started, when that process is shown to be the job's", () => {
    const w = world();
    const job = w.offer("sleep 600");
    w.started(job, 61);
    w.jobs.tick();
    expect(w.jobs.kill(w.jobs.get("t1", job.id)!)).toBe(true);
    expect(w.killed).toEqual([61]);
    expect(w.ended[0]!.job.status).toBe("killed");
  });

  it("ends nothing when the process id names something that is not this job: the file is the bot's to write", () => {
    const w = world();
    const job = w.offer("sleep 600");
    w.started(job, 71);
    w.jobs.tick();
    // The bot's shell wrote another process's id there: the person's editor, or this app.
    w.alive.set(999, "/Applications/Editor.app/Contents/MacOS/Editor");
    w.files.set(jobFiles("/work", job.id).pid, "999\n");
    expect(w.jobs.kill(w.jobs.get("t1", job.id)!)).toBe(false);
    w.files.set(jobFiles("/work", job.id).pid, `${process.pid}\n`);
    w.alive.set(process.pid, `node ${job.id}`);
    expect(w.jobs.kill(w.jobs.get("t1", job.id)!)).toBe(false);
    for (const bad of ["1", "0", "-5", "abc", ""]) {
      w.files.set(jobFiles("/work", job.id).pid, bad);
      w.alive.set(1, `launchd ${job.id}`);
      w.jobs.kill(w.jobs.get("t1", job.id) ?? job);
    }
    expect(w.killed).toEqual([]);
    expect(w.alive.has(999)).toBe(true);
  });

  it("forgets an offer that was never started, and stops every job of a conversation at once", () => {
    const w = world();
    const never = w.offer("make a");
    expect(w.jobs.kill(never)).toBe(true);
    expect(w.jobs.get("t1", never.id)).toBeUndefined();
    const a = w.offer("make b"), b = w.offer("make c"), other = w.offer("make d", { conversationId: "t2" });
    w.started(a, 81); w.started(b, 82); w.started(other, 83);
    w.jobs.tick();
    w.jobs.killFor("t1");
    expect(w.killed.sort()).toEqual([81, 82]);
    expect(w.jobs.running("t2").map((one) => one.id)).toEqual([other.id]);
  });
});

describe("across a restart", () => {
  it("ends what finished while nobody watched, stops what still runs, and forgets an offer never taken", () => {
    const w = world();
    const done = w.offer("make a"), still = w.offer("make b"), never = w.offer("make c");
    w.started(done, 91); w.started(still, 92);
    w.jobs.tick();
    w.exits(done, 0, "built\n");
    const after = w.make();
    after.recover();
    expect(w.ended.map((one) => [one.job.id, one.job.status])).toEqual([[done.id, "finished"], [still.id, "lost"]]);
    expect(w.killed).toEqual([92]);
    expect(after.get("t1", never.id)).toBeUndefined();
    expect(after.running("t1")).toEqual([]);
  });

  it("keeps watching a job it cannot stop yet after a start, and ends it once it can", () => {
    const w = world();
    const job = w.offer("sleep 600");
    w.started(job, 95);
    w.jobs.tick();
    // The listing of processes fails for a moment: the process cannot be shown to be this job's.
    const line = w.alive.get(95)!;
    w.alive.set(95, "");
    const after = w.make();
    after.recover();
    expect(w.killed).toEqual([]);
    expect(w.ended).toEqual([]);
    expect(after.running("t1").map((one) => one.id), "still open, so still watched").toEqual([job.id]);
    // Nothing else starts the clock after a restart: recovering does, and the clock alone ends the job.
    const scheduled = w.timers.length;
    expect(scheduled).toBeGreaterThan(0);
    w.timers.at(-1)!();
    expect(w.ended).toEqual([]);
    expect(w.timers.length, "it looks again").toBeGreaterThan(scheduled);
    w.alive.set(95, line);
    w.timers.at(-1)!();
    expect(w.killed).toEqual([95]);
    expect(w.ended.map((one) => [one.job.id, one.job.status])).toEqual([[job.id, "lost"]]);
  });

  it("stops what it watched when the app closes, and wakes nobody for it", () => {
    const w = world();
    const job = w.offer("sleep 600");
    w.started(job, 101);
    w.jobs.tick();
    w.jobs.stopAll();
    expect(w.killed).toEqual([101]);
    expect(w.ended).toEqual([]);
  });

  it("starts from nothing when its list cannot be read, keeping the unreadable file beside it", () => {
    const fs = memoryFs();
    fs.files.set("/data/core/jobs.json", "{not json");
    const w = world(fs);
    expect(w.jobs.list("t1")).toEqual([]);
    expect(fs.files.get("/data/core/jobs.json.unreadable")).toBe("{not json");
  });
});

describe.skipIf(process.platform === "win32")("on the machine itself", () => {
  const dirs: string[] = [];
  afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
  function real() {
    const folder = mkdtempSync(join(tmpdir(), "perseva-jobs-"));
    dirs.push(folder);
    const ended: { job: Job; report: string }[] = [];
    let n = 0;
    const jobs = createJobs({ fs: memoryFs(), clock: { now: () => Date.now() }, newId: () => `real-${process.pid}-${++n}`, statePath: "/jobs.json", ports: nodeJobPorts, schedule: () => {}, ended: (job, report) => void ended.push({ job: { ...job }, report }) });
    const run = (command: string, timeoutS?: number) => {
      const offer = jobs.offer({ botId: "b1", conversationId: "t1", command, folder, ...(timeoutS ? { timeoutS } : {}) });
      if (!offer.ok) throw new Error(offer.message);
      // The bot's shell tool: the line as written, in a shell that returns at once.
      execFileSync("/bin/sh", ["-c", jobLine(offer.job)], { cwd: folder, timeout: 10_000 });
      return offer.job;
    };
    const until = async (done: () => boolean) => { for (let i = 0; i < 200 && !done(); i++) { jobs.tick(); await new Promise((resolve) => setTimeout(resolve, 50)); } };
    return { folder, jobs, ended, run, until };
  }

  it("the line runs the command detached, the shell returns at once, and the exit code and output come back", async () => {
    const r = real();
    const began = Date.now();
    const job = r.run("sh -c 'echo started; sleep 1; echo done; exit 3'");
    expect(Date.now() - began).toBeLessThan(900);
    await r.until(() => r.jobs.running("t1").length === 1);
    expect(r.jobs.report(r.jobs.get("t1", job.id)!)).toContain("has been running");
    await r.until(() => r.ended.length === 1);
    expect(r.ended[0]!.job).toMatchObject({ status: "finished", exitCode: 3 });
    expect(r.ended[0]!.report).toContain("failed (exit code 3)");
    expect(r.ended[0]!.report).toContain("started\ndone");
    expect(readFileSync(jobFiles(r.folder, job.id).log, "utf8")).toBe("started\ndone\n");
    expect(existsSync(jobFiles(r.folder, job.id).pid)).toBe(false);
  });

  it("a folder to start in that cannot be entered ends the job with that error, and the command runs nowhere else", async () => {
    const r = real();
    const offer = r.jobs.offer({ botId: "b1", conversationId: "t1", command: "touch ran-here", folder: r.folder });
    if (!offer.ok) throw new Error(offer.message);
    execFileSync("/bin/sh", ["-c", jobLine({ ...offer.job, cwd: join(r.folder, "gone") })], { cwd: r.folder, timeout: 10_000 });
    await r.until(() => r.ended.length === 1);
    expect(r.ended[0]!.job.status).toBe("finished");
    expect(r.ended[0]!.job.exitCode).not.toBe(0);
    expect(r.ended[0]!.report).toContain("gone");
    expect(existsSync(join(r.folder, "ran-here"))).toBe(false);
  });

  it("stopping it ends the command itself, not only the shell around it", async () => {
    const r = real();
    const job = r.run("sleep 300");
    await r.until(() => r.jobs.running("t1").length === 1);
    const shell = Number(readFileSync(jobFiles(r.folder, job.id).pid, "utf8"));
    const childrenOf = (pid: number) => execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" }).split("\n").map((line) => line.trim().split(/\s+/).map(Number)).filter(([, parent]) => parent === pid).map(([child]) => child!);
    expect(nodeJobPorts.commandOf(shell)).toContain(job.id);
    let command: number[] = [];
    await r.until(() => (command = childrenOf(shell)).length > 0);
    expect(command).toHaveLength(1);
    expect(nodeJobPorts.commandOf(command[0]!)).toContain("sleep 300");
    expect(r.jobs.kill(r.jobs.get("t1", job.id)!)).toBe(true);
    expect(r.ended[0]!.job.status).toBe("killed");
    await r.until(() => !nodeJobPorts.alive(shell) && !nodeJobPorts.alive(command[0]!));
    expect(nodeJobPorts.alive(shell)).toBe(false);
    expect(nodeJobPorts.alive(command[0]!)).toBe(false);
  });

  it("is stopped at its time limit", async () => {
    const r = real();
    const job = r.run("sleep 300", 1);
    await r.until(() => r.ended.length === 1);
    expect(r.ended[0]!.job).toMatchObject({ id: job.id, status: "timed_out" });
  });

  it("does not read through a link planted where its log should be", () => {
    const r = real();
    const secret = join(r.folder, "secret.txt");
    writeFileSync(secret, "the owner's private key");
    const offer = r.jobs.offer({ botId: "b1", conversationId: "t1", command: "true", folder: r.folder });
    if (!offer.ok) throw new Error(offer.message);
    symlinkSync(secret, jobFiles(r.folder, offer.job.id).log);
    symlinkSync(secret, jobFiles(r.folder, offer.job.id).exit);
    expect(nodeJobPorts.tail(jobFiles(r.folder, offer.job.id).log, 2_000)).toBeNull();
    expect(nodeJobPorts.read(jobFiles(r.folder, offer.job.id).exit)).toBeNull();
    expect(r.jobs.report(offer.job)).not.toContain("private key");
  });
});
