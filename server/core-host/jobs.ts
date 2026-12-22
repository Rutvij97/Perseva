// Copyright (c) 2026 the Perseva authors.
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, rmSync } from "node:fs";

import {
  JOB_LOG_MAX_BYTES, JOB_OFFER_MS, JOB_TAIL_CHARS, JOB_TIMEOUT_MAX_S, JOB_TIMEOUT_S, JOBS_RUNNING_MAX, jobFiles, jobReport, notOneCommand, type Job,
} from "../../core/jobs/job.ts";
import type { ClockPort, FsPort } from "../../core/ports.ts";
import { readState } from "../../core/state-file.ts";

/** What the host does to the machine for a job. It never starts a command. */
export interface JobPorts {
  mkdir(dir: string): void;
  /** A small file's text; null when it is not there. */
  read(path: string): string | null;
  /** The end of a file and its size; null when it is not there, or is a link to somewhere else. */
  tail(path: string, chars: number): { text: string; bytes: number } | null;
  remove(path: string): void;
  alive(pid: number): boolean;
  /** The command line a process was started with; "" when it is gone or cannot be read. */
  commandOf(pid: number): string;
  /** Ends a process and everything it started. */
  killTree(pid: number): void;
}

export const JOB_WATCH_MS = 1_000;
/** A process that is gone with no exit code written is looked for this many more times first: the code is written a
 * moment after the command ends. */
const LOST_AFTER_MISSES = 3;
const KEPT_ENDED_PER_CONVERSATION = 12;

export interface JobsDeps {
  fs: FsPort;
  clock: ClockPort;
  newId(): string;
  statePath: string;
  ports: JobPorts;
  /** Runs `run` after `ms`. */
  schedule(run: () => void, ms: number): void;
  /** A job ended, however it ended. `report` is where it stands, in words for the bot. */
  ended(job: Job, report: string): void;
  log?(line: string): void;
}

export type JobOffer = { ok: true; job: Job } | { ok: false; message: string };

export function createJobs(deps: JobsDeps) {
  const { fs, clock, ports } = deps;
  const all: Job[] = readState(fs, deps.statePath, (data) => {
    const file = data as { version?: number; jobs?: unknown } | null;
    if (file?.version !== 1 || !Array.isArray(file.jobs)) return undefined;
    return file.jobs.filter((job): job is Job => Boolean(job) && typeof job.id === "string" && typeof job.conversationId === "string" && typeof job.botId === "string" && typeof job.folder === "string" && typeof job.command === "string");
  }) ?? [];
  const misses = new Map<string, number>();
  const unstoppable = new Map<string, number>();
  /** Jobs found running after a start whose process could not be shown to be theirs: watched until it can be stopped. */
  const orphaned = new Set<string>();
  let watching = false;

  const open = (job: Job) => job.status === "offered" || job.status === "running";
  const save = () => {
    try {
      fs.writeAtomic(deps.statePath, JSON.stringify({ version: 1, jobs: all }));
    } catch (error) {
      deps.log?.(`core jobs: the list could not be saved: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const tailOf = (job: Job) => ports.tail(jobFiles(job.folder, job.id).log, JOB_TAIL_CHARS);
  const report = (job: Job) => jobReport(job, tailOf(job)?.text ?? "", clock.now());
  const pidOf = (job: Job): number | null => {
    const pid = Number.parseInt(ports.read(jobFiles(job.folder, job.id).pid)?.trim() ?? "", 10);
    return Number.isSafeInteger(pid) && pid > 1 ? pid : null;
  };
  /** The pid file is written by the bot's own shell, so what it names is ended only when that process is this job's:
   * its command line carries the job's id, which nothing else on the machine does. */
  const ours = (job: Job, pid: number) => pid !== process.pid && pid !== process.ppid && ports.commandOf(pid).includes(job.id);

  function stop(job: Job): boolean {
    const pid = pidOf(job);
    if (pid === null || !ports.alive(pid)) return true;
    if (!ours(job, pid)) return false;
    ports.killTree(pid);
    return true;
  }

  function end(job: Job, status: Exclude<Job["status"], "offered" | "running">, exitCode?: number): void {
    job.status = status;
    job.finishedAt = clock.now();
    if (exitCode !== undefined) job.exitCode = exitCode;
    misses.delete(job.id);
    unstoppable.delete(job.id);
    orphaned.delete(job.id);
    const said = report(job);
    const files = jobFiles(job.folder, job.id);
    ports.remove(files.pid);
    ports.remove(files.exit);
    const ended = all.filter((one) => one.conversationId === job.conversationId && !open(one));
    // A job let go of takes its output with it: nothing lists it any more, and the logs would only pile up on the disk.
    for (const old of ended.slice(0, Math.max(0, ended.length - KEPT_ENDED_PER_CONVERSATION))) {
      all.splice(all.indexOf(old), 1);
      ports.remove(jobFiles(old.folder, old.id).log);
    }
    save();
    try {
      deps.ended(job, said);
    } catch (error) {
      deps.log?.(`core jobs: job ${job.id} ended and the conversation could not be told: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function look(job: Job): void {
    const files = jobFiles(job.folder, job.id);
    const now = clock.now();
    if (job.status === "offered") {
      if (ports.read(files.pid) === null) {
        if (now - job.offeredAt >= JOB_OFFER_MS) { all.splice(all.indexOf(job), 1); save(); }
        return;
      }
      job.status = "running";
      job.startedAt = now;
      save();
    }
    const code = ports.read(files.exit);
    if (code !== null) {
      const exitCode = Number.parseInt(code.trim(), 10);
      return end(job, "finished", Number.isSafeInteger(exitCode) ? exitCode : 1);
    }
    const pid = pidOf(job);
    if (pid === null || !ports.alive(pid)) {
      const missed = (misses.get(job.id) ?? 0) + 1;
      misses.set(job.id, missed);
      if (missed >= LOST_AFTER_MISSES) end(job, "lost");
      return;
    }
    misses.delete(job.id);
    const over = orphaned.has(job.id) ? "lost" : now - (job.startedAt ?? job.offeredAt) >= job.timeoutS * 1000 ? "timed_out" : (tailOf(job)?.bytes ?? 0) > JOB_LOG_MAX_BYTES ? "killed" : null;
    if (!over) return;
    // A process that could not be shown to be this job's (the listing failed for a moment) is tried again on the next
    // looks before the job is closed: closed at once, it would run on with nothing watching its time or its output.
    if (!stop(job)) return void unstoppable.set(job.id, (unstoppable.get(job.id) ?? 0) + 1);
    unstoppable.delete(job.id);
    end(job, over);
  }

  function tick(): void {
    for (const job of all.filter(open)) {
      try {
        look(job);
      } catch (error) {
        deps.log?.(`core jobs: job ${job.id} could not be looked at: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  function watch(): void {
    if (watching || !all.some(open)) return;
    watching = true;
    deps.schedule(() => {
      watching = false;
      tick();
      watch();
    }, JOB_WATCH_MS);
  }

  return {
    /** A job the bot may start: its files have a folder, and the line to run is the caller's to give. */
    offer(input: { botId: string; conversationId: string; command: string; folder: string; cwd?: string; timeoutS?: number }): JobOffer {
      const refusal = notOneCommand(input.command);
      if (refusal) return { ok: false, message: refusal };
      if (input.timeoutS !== undefined && !(Number.isInteger(input.timeoutS) && input.timeoutS >= 1 && input.timeoutS <= JOB_TIMEOUT_MAX_S)) {
        return { ok: false, message: `timeout_s is a whole number of seconds from 1 to ${JOB_TIMEOUT_MAX_S}.` };
      }
      if (input.cwd !== undefined && (!input.cwd.startsWith("/") || /[\n\r\0]/.test(input.cwd))) return { ok: false, message: "cwd is the full path of a folder." };
      const mine = all.filter((job) => job.botId === input.botId && open(job));
      if (mine.length >= JOBS_RUNNING_MAX) return { ok: false, message: `You have ${mine.length} background jobs open, which is the most there can be. Wait for one to end, or stop one with job kill.` };
      const job: Job = {
        id: deps.newId(), botId: input.botId, conversationId: input.conversationId, command: input.command.trim(), folder: input.folder,
        ...(input.cwd ? { cwd: input.cwd } : {}), timeoutS: input.timeoutS ?? JOB_TIMEOUT_S, status: "offered", offeredAt: clock.now(),
      };
      try {
        ports.mkdir(jobFiles(job.folder, job.id).dir);
      } catch (error) {
        return { ok: false, message: `The folder for the job's output could not be made: ${error instanceof Error ? error.message : String(error)}` };
      }
      all.push(job);
      save();
      watch();
      return { ok: true, job };
    },
    get: (conversationId: string, id: string): Job | undefined => all.find((job) => job.id === id && job.conversationId === conversationId),
    list: (conversationId: string): Job[] => all.filter((job) => job.conversationId === conversationId),
    running: (conversationId: string): Job[] => all.filter((job) => job.conversationId === conversationId && job.status === "running"),
    report,
    /** Stops a job. False when it runs and could not be shown to be this job's process, so nothing was ended. */
    kill(job: Job): boolean {
      if (!open(job)) return true;
      if (job.status === "offered" && pidOf(job) === null) { all.splice(all.indexOf(job), 1); save(); return true; }
      if (!stop(job)) return false;
      end(job, "killed");
      return true;
    },
    /** Every job of a conversation, stopped; for a goal the person stopped and a conversation that is gone. */
    killFor(conversationId: string): void {
      for (const job of all.filter((one) => one.conversationId === conversationId && open(one))) this.kill(job);
    },
    /** The app is closing: nothing it watched is left running with nobody to watch it. Nobody is woken. */
    stopAll(): void {
      for (const job of all.filter(open)) {
        try { stop(job); } catch { /* closing must not fail on one job */ }
      }
    },
    /** After a start: what ended while nobody watched is ended now, and what still runs is stopped, since nobody
     * knows how long it has been without a watcher. */
    recover(): void {
      for (const job of all.filter(open)) {
        const files = jobFiles(job.folder, job.id);
        if (job.status === "offered" && ports.read(files.pid) === null) { all.splice(all.indexOf(job), 1); continue; }
        if (ports.read(files.exit) !== null) { job.status = "running"; look(job); continue; }
        // One that cannot be stopped yet (its process could not be shown to be this job's) is not closed: closed, it would
        // run on with nothing watching it. It stays open and is stopped on a later look.
        if (!stop(job)) { job.status = "running"; orphaned.add(job.id); continue; }
        end(job, "lost");
      }
      // What is still open is looked at again on the clock: nothing else may ever start it.
      if (all.some(open)) watch();
      save();
    },
    tick,
  };
}

export type Jobs = ReturnType<typeof createJobs>;

/** By its full path: a server started with a short PATH still has to find it, or it could stop nothing. */
const PS = ["/bin/ps", "/usr/bin/ps"].find((path) => existsSync(path)) ?? "ps";

function descendants(root: number): number[] {
  let table = "";
  try {
    table = execFileSync(PS, ["-axo", "pid=,ppid="], { encoding: "utf8", timeout: 5_000 });
  } catch {
    return [];
  }
  const children = new Map<number, number[]>();
  for (const line of table.split("\n")) {
    const [pid, parent] = line.trim().split(/\s+/).map(Number);
    if (pid && parent) children.set(parent, [...(children.get(parent) ?? []), pid]);
  }
  const found: number[] = [];
  for (const queue = [root]; queue.length;) {
    for (const child of children.get(queue.shift()!) ?? []) { found.push(child); queue.push(child); }
  }
  return found;
}

const signal = (pid: number, name: NodeJS.Signals | 0): boolean => {
  try {
    process.kill(pid, name);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** The machine as it is. POSIX only: a job is never offered where these cannot work. */
export const nodeJobPorts: JobPorts = {
  mkdir: (dir) => void mkdirSync(dir, { recursive: true }),
  read: (path) => {
    try {
      return lstatSync(path).isFile() ? readFileSync(path, "utf8").slice(0, 64) : null;
    } catch {
      return null;
    }
  },
  tail: (path, chars) => {
    let handle: number | undefined;
    try {
      if (!lstatSync(path).isFile()) return null;
      handle = openSync(path, "r");
      const bytes = fstatSync(handle).size;
      const want = Math.min(bytes, chars * 4);
      const buffer = Buffer.alloc(want);
      readSync(handle, buffer, 0, want, bytes - want);
      return { text: buffer.toString("utf8").slice(-chars), bytes };
    } catch {
      return null;
    } finally {
      if (handle !== undefined) closeSync(handle);
    }
  },
  remove: (path) => rmSync(path, { force: true }),
  alive: (pid) => signal(pid, 0),
  commandOf: (pid) => {
    try {
      return execFileSync(PS, ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8", timeout: 5_000 }).trim();
    } catch {
      return "";
    }
  },
  killTree: (pid) => {
    const tree = [...descendants(pid), pid];
    for (const one of tree) signal(one, "SIGTERM");
    setTimeout(() => { for (const one of tree) if (signal(one, 0)) signal(one, "SIGKILL"); }, 2_000).unref();
  },
};
