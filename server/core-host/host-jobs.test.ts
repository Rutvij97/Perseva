// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { jobFiles } from "../../core/jobs/job.ts";
import { manualClock, memoryFs } from "../../core/testing/memory-ports.ts";
import { createCoreHost, type CoreHostDeps, type HostEvent } from "./host.ts";
import type { JobPorts } from "./jobs.ts";

const BOT = "bot-1";
const THREAD = "thread-1";
const FOLDER = "/work/site";

function world(overrides: Partial<CoreHostDeps> = {}, fs = memoryFs(), clock = manualClock()) {
  const files = new Map<string, string>();
  const alive = new Map<number, string>();
  const killed: number[] = [];
  const ports: JobPorts = {
    mkdir: () => {}, read: (path) => files.get(path) ?? null,
    tail: (path, chars) => (files.has(path) ? { text: files.get(path)!.slice(-chars), bytes: files.get(path)!.length } : null),
    remove: (path) => void files.delete(path), alive: (pid) => alive.has(pid), commandOf: (pid) => alive.get(pid) ?? "",
    killTree: (pid) => { killed.push(pid); alive.delete(pid); },
  };
  const w = { started: [] as { text: string; threadId: string }[], timers: [] as (() => void)[], busy: false, supported: true, folder: FOLDER as string | null, files, alive, killed, fs, clock };
  let n = 0;
  const make = () => createCoreHost({
    dataDir: "/data", fs, clock, newId: () => `id${++n}`, knows: (botId) => botId === BOT, canStart: () => !w.busy,
    startTurn: async (_botId, text, opts) => void w.started.push({ text, threadId: opts.threadId }),
    caps: () => ({ install: { work: 1_000_000, background: 1_000 } }), schedule: (run) => void w.timers.push(run),
    jobs: { supported: () => w.supported, folder: () => w.folder, ports },
    engineOf: () => ({ name: "claude-main", model: "claude-sonnet-5" }),
    ...overrides,
  });
  let host = make();
  /** Runs what is due, leaving the job watcher's own next look for the test to ask for. */
  const flush = () => { for (let i = 0; i < 50 && w.timers.length; i++) { const due = w.timers.splice(0); for (const run of due) run(); } };
  const emit = (event: HostEvent) => host.onEvent(event, BOT);
  const turn = (id: string, work?: () => void, more: { stopReason?: string; ok?: boolean } = {}) => {
    emit({ type: "turn.started", threadId: THREAD, turnId: id });
    work?.();
    emit({ type: "item.completed", threadId: THREAD, turnId: id, itemType: "assistant_text", text: `reply ${id}` });
    emit({ type: "turn.completed", threadId: THREAD, turnId: id, ok: more.ok ?? true, stopReason: more.stopReason ?? null, usage: { input: 1_000, output: 100, cachedInput: 800 } });
  };
  const tool = (name: string, input: unknown) => host.tool(BOT, THREAD, name, input);
  /** The bot asks for a job and runs the line it is given, as its shell would. */
  const start = (command: string, pid: number): string => {
    const said = tool("run_command", { command });
    if (said.isError) throw new Error(said.text);
    const id = /Job (\S+) is ready/.exec(said.text)![1]!;
    alive.set(pid, `/bin/zsh -c ${said.text}`);
    files.set(jobFiles(FOLDER, id).pid, String(pid));
    host.lookAtJobs();
    return id;
  };
  const exits = (id: string, code: number, output: string) => {
    files.set(jobFiles(FOLDER, id).exit, String(code));
    files.set(jobFiles(FOLDER, id).log, output);
    for (const [pid, line] of alive) if (line.includes(`${id}.log`)) alive.delete(pid);
    host.lookAtJobs();
  };
  const ledger = () => [...fs.files.entries()].filter(([path]) => path.includes("/usage/")).flatMap(([, text]) => text.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { purpose: string }));
  return Object.assign(w, { get host() { return host; }, restart: () => { w.timers.length = 0; host = make(); host.recover(); }, flush, emit, turn, tool, start, exits, ledger });
}

describe("a command left running", () => {
  it("is offered as a line for the bot's own shell, and the bot is woken with its result when it ends", () => {
    const w = world();
    let id = "";
    w.turn("t1", () => {
      const said = w.tool("run_command", { command: "npm test" });
      expect(said.isError).toBeUndefined();
      expect(said.text).toContain("Run exactly this line with your shell tool, unchanged:");
      expect(said.text).toContain(`( nohup npm test > '${FOLDER}/.perseva-jobs/`);
      id = w.start("pnpm build", 501);
    });
    w.flush();
    expect(w.started, "nothing starts while the command runs").toEqual([]);
    expect(w.tool("job", { action: "poll", job_id: id }).text).toContain("(pnpm build) has been running");

    w.clock.advance(4 * 60_000);
    w.exits(id, 0, "built 212 files\n");
    w.flush();
    expect(w.started).toHaveLength(1);
    expect(w.started[0]).toMatchObject({ threadId: THREAD });
    expect(w.started[0]!.text).toContain("[Perseva: background work you started has ended. This is not a message from the person.]");
    expect(w.started[0]!.text).toContain(`Job ${id} (pnpm build) finished (exit code 0) after 4 min.\nLast output:\nbuilt 212 files`);

    // The turn it starts is counted as a wake, not as the person's.
    w.turn("t2");
    expect(w.ledger().map((row) => row.purpose)).toEqual(["job_wake"]);
    w.flush();
    expect(w.started, "one wake for one ending").toHaveLength(1);
  });

  it("wakes for a failure and a time limit as it does for a success, and once for several that ended together", () => {
    const w = world();
    let a = "", b = "";
    w.turn("t1", () => { a = w.start("make a", 511); b = w.start("make b", 512); });
    w.exits(a, 2, "error: no rule\n");
    w.exits(b, 0, "ok\n");
    w.flush();
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.text).toContain("(make a) failed (exit code 2)");
    expect(w.started[0]!.text).toContain("(make b) finished (exit code 0)");
  });

  it("waits for the turn that is running, and is told when that turn ends", () => {
    const w = world();
    let id = "";
    w.turn("t1", () => { id = w.start("make all", 521); });
    w.emit({ type: "turn.started", threadId: THREAD, turnId: "t2" });
    w.busy = true;
    w.exits(id, 0, "done\n");
    w.flush();
    expect(w.started, "the person's turn is not talked over").toEqual([]);
    w.busy = false;
    w.emit({ type: "item.completed", threadId: THREAD, turnId: "t2", itemType: "assistant_text", text: "answer" });
    w.emit({ type: "turn.completed", threadId: THREAD, turnId: "t2", ok: true, stopReason: null, usage: { input: 1, output: 1 } });
    w.flush();
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.text).toContain("(make all) finished");
  });

  it("is not offered where a command cannot outlive its step, where there is no folder, or for what is not one command", () => {
    const w = world();
    w.supported = false;
    expect(w.tool("run_command", { command: "npm test" })).toMatchObject({ isError: true, text: expect.stringContaining("cannot be left running here") });
    w.supported = true;
    w.folder = null;
    expect(w.tool("run_command", { command: "npm test" })).toMatchObject({ isError: true, text: expect.stringContaining("no folder") });
    w.folder = FOLDER;
    expect(w.tool("run_command", { command: "npm i && npm test" })).toMatchObject({ isError: true, text: expect.stringContaining("one command") });
    expect(w.tool("run_command", {})).toMatchObject({ isError: true });
    expect(w.tool("run_command", { command: "npm test", timeout_s: "soon" })).toMatchObject({ isError: true });
    expect(world({ jobs: undefined }).tool("run_command", { command: "npm test" })).toMatchObject({ isError: true, text: "Background commands are not available here." });
  });

  it("can be listed, looked at and stopped by the bot, and stopping it wakes nobody", () => {
    const w = world();
    expect(w.tool("job", { action: "list" }).text).toBe("You have no background jobs in this conversation.");
    let id = "";
    w.turn("t1", () => { id = w.start("sleep 600", 531); });
    expect(w.tool("job", { action: "list" }).text).toContain(`Job ${id} (sleep 600) has been running`);
    expect(w.tool("job", { action: "poll", job_id: "nope" })).toMatchObject({ isError: true });
    expect(w.tool("job", { action: "dance" })).toMatchObject({ isError: true });
    expect(w.tool("job", { action: "kill", job_id: id }).text).toContain("was stopped before it ended");
    expect(w.killed).toEqual([531]);
    w.flush();
    expect(w.started).toEqual([]);
  });

  it("says so, and stops nothing, when the process on file cannot be shown to be the job's", () => {
    const w = world();
    let id = "";
    w.turn("t1", () => { id = w.start("sleep 600", 541); });
    w.alive.set(77, "/Applications/Editor.app/Contents/MacOS/Editor");
    w.files.set(jobFiles(FOLDER, id).pid, "77");
    const said = w.tool("job", { action: "kill", job_id: id });
    expect(said).toMatchObject({ isError: true, text: expect.stringContaining("it stopped nothing") });
    expect(w.killed).toEqual([]);
  });
});

describe("a goal beside a command left running", () => {
  const openGoal = (w: ReturnType<typeof world>) => w.host.goalTool(BOT, THREAD, "goal_open", { objective: "Ship the site", done_when: "deployed", items: ["build", "deploy"] });

  it("waits for the command when the bot's turn ends, instead of taking steps with nothing to do, and goes on when it ends", () => {
    const w = world();
    let id = "";
    w.turn("t1", () => { openGoal(w); id = w.start("pnpm build", 601); });
    w.flush();
    expect(w.started, "no next step while the build runs").toEqual([]);
    expect(w.host.goals.current(THREAD)).toMatchObject({ status: "waiting", waitingOn: { kind: "job", ref: id } });

    w.exits(id, 0, "built\n");
    w.flush();
    expect(w.host.goals.current(THREAD)!.status).toBe("active");
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.text).toContain("(pnpm build) finished (exit code 0)");

    // The turn that carries the result is a step like any other: the goal goes on after it.
    w.turn("t2", () => void w.host.goalTool(BOT, THREAD, "goal_items", { update: [{ id: w.host.goals.current(THREAD)!.items[0]!.id, status: "done" }] }));
    w.flush();
    expect(w.started).toHaveLength(2);
    expect(w.started[1]!.text).toContain("Goal continues.");
  });

  it("keeps what an ended command said until a paused goal is resumed, and gives it with the next step", () => {
    const w = world();
    let id = "";
    w.turn("t1", () => { openGoal(w); id = w.start("pnpm build", 611); });
    w.flush();
    const goal = w.host.goals.current(THREAD)!;
    expect(w.host.person(goal.id, "pause").ok).toBe(true);
    w.exits(id, 1, "type error in app.ts\n");
    w.flush();
    expect(w.started).toEqual([]);
    expect(w.host.person(goal.id, "resume").ok).toBe(true);
    w.flush();
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.text).toContain("(pnpm build) failed (exit code 1)");
    expect(w.started[0]!.text).toContain("Goal continues.");
  });

  it("the person's Stop ends the goal's commands too, and nothing is woken for them", () => {
    const w = world();
    w.turn("t1", () => { openGoal(w); w.start("pnpm build", 621); w.start("pnpm test", 622); });
    w.flush();
    expect(w.host.person(w.host.goals.current(THREAD)!.id, "stop").ok).toBe(true);
    expect(w.killed.sort()).toEqual([621, 622]);
    w.flush();
    expect(w.started).toEqual([]);
  });

  it("pauses, saying why, when the day's work budget is used by the time the command ends", () => {
    const w = world({ caps: () => ({ install: { work: 0, background: 1_000 } }) });
    let id = "";
    w.turn("t1", () => { openGoal(w); id = w.start("pnpm build", 631); });
    w.flush();
    w.exits(id, 0, "built\n");
    w.flush();
    expect(w.started).toEqual([]);
    expect(w.host.goals.current(THREAD)).toMatchObject({ status: "paused" });
  });
});

describe("a restart with a command still running", () => {
  it("ends the command, and the bot is told its outcome is unknown", () => {
    const w = world();
    let id = "";
    w.turn("t1", () => { id = w.start("pnpm build", 701); });
    w.restart();
    expect(w.killed).toEqual([701]);
    w.flush();
    expect(w.started).toHaveLength(1);
    expect(w.started[0]!.text).toContain(`Job ${id} (pnpm build) is no longer running and left no exit code; its outcome is unknown`);
  });

  it("closing the app stops what it watched", () => {
    const w = world();
    w.turn("t1", () => void w.start("pnpm build", 711));
    w.host.stopJobs();
    expect(w.killed).toEqual([711]);
    expect(w.started).toEqual([]);
  });
});
