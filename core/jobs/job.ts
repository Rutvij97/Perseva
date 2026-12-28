// Copyright (c) 2026 the Perseva authors.
import type { ToolDefinition } from "../context/prompt.ts";

/**
 * A command that outlives the step that started it. The host never runs it: the bot starts it with the engine's own
 * shell tool, by a line the host writes, so the engine's permission mode, the bot's allow and deny rules and the
 * safety floor read it exactly as they read any other command. The host owns only what follows: the log, the end, and
 * waking the bot.
 */
export type JobStatus = "offered" | "running" | "finished" | "killed" | "timed_out" | "lost";

export interface Job {
  id: string;
  botId: string;
  conversationId: string;
  command: string;
  /** The folder the conversation works in, which holds the job's files. */
  folder: string;
  /** Where the command runs, when that is not the conversation's folder. */
  cwd?: string;
  timeoutS: number;
  status: JobStatus;
  offeredAt: number;
  startedAt?: number;
  finishedAt?: number;
  /** Absent when the command did not end by itself, or ended with nobody left to write it down. */
  exitCode?: number;
}

export const JOBS_RUNNING_MAX = 4;
export const JOB_TIMEOUT_S = 30 * 60;
export const JOB_TIMEOUT_MAX_S = 6 * 60 * 60;
/** An offered line the bot never ran is forgotten after this. */
export const JOB_OFFER_MS = 5 * 60_000;
export const JOB_COMMAND_MAX_CHARS = 2_000;
export const JOB_TAIL_CHARS = 2_000;
/** A log past this is a runaway: the job is stopped. */
export const JOB_LOG_MAX_BYTES = 50 * 1024 * 1024;
export const JOBS_FOLDER = ".perseva-jobs";

/**
 * Why a command cannot be a background job as written; null when it can. A job is one command: anything that joins
 * commands, runs one inside another or redirects is refused, because the line the host writes around it must leave
 * the command standing by itself for the engine's rules to read. A script file is the way to run several.
 */
export function notOneCommand(command: string): string | null {
  const text = command.trim();
  if (!text) return "command is empty.";
  if (text.length > JOB_COMMAND_MAX_CHARS) return `command is ${text.length} characters; at most ${JOB_COMMAND_MAX_CHARS}. Put it in a script file and run that.`;
  const several = "A background job is one command. Put several, a pipe or a redirect in a script file and run that.";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === "\n" || char === "\r") return several;
    if (quote === "'") { if (char === "'") quote = null; continue; }
    if (char === "\\") { i += 1; continue; }
    if (char === "`" || (char === "$" && text[i + 1] === "(")) return several;
    if (char === "$" && text[i + 1] === "{") {
      const close = text.indexOf("}", i);
      if (close < 0) return several;
      i = close;
      continue;
    }
    if (quote === '"') { if (char === '"') quote = null; continue; }
    if (char === "'" || char === '"') { quote = char; continue; }
    if (";&|<>(){}".includes(char)) return several;
    if (char === "#" && (i === 0 || /\s/.test(text[i - 1]!))) return "command has a comment in it; leave the comment out.";
  }
  if (quote) return "command has a quote that is never closed.";
  if (/^(?:\w+=\S*\s+)*(?:cd|exit|exec|source|\.|eval|trap|wait|fg|bg|disown)(?:\s|$)/.test(text)) return "That is a shell builtin, not a command to leave running. Give the program to run; use cwd for the folder.";
  return null;
}

const quoted = (path: string) => `'${path.replace(/'/g, "'\\''")}'`;

export function jobFiles(folder: string, id: string): { dir: string; log: string; exit: string; pid: string } {
  const dir = `${folder.replace(/\/+$/, "")}/${JOBS_FOLDER}`;
  return { dir, log: `${dir}/${id}.log`, exit: `${dir}/${id}.exit`, pid: `${dir}/${id}.pid` };
}

/**
 * The line the bot runs with its shell tool. The command stands by itself behind `nohup`, which Claude Code's rules
 * read through (2.1: timeout, time, nice, nohup and stdbuf are taken off before a rule is matched) and so does the
 * safety floor. The hang-up signal is ignored for the whole group, so the part that writes the exit code down lives
 * as long as the command does. The group's own output goes nowhere: a shell tool waits for whatever still holds its
 * output open, and would wait for the command to end. A folder to start in is entered inside the group: one that cannot
 * be entered ends the job with that error in its log, and the command never runs anywhere else.
 */
export function jobLine(job: Pick<Job, "id" | "command" | "folder" | "cwd">): string {
  const files = jobFiles(job.folder, job.id);
  const enter = job.cwd && job.cwd !== job.folder ? `cd ${quoted(job.cwd)} 2> ${quoted(files.log)} && ` : "";
  return `trap '' HUP; ( ${enter}nohup ${job.command.trim()} > ${quoted(files.log)} 2>&1; echo $? > ${quoted(files.exit)} ) > /dev/null 2>&1 < /dev/null & echo $! > ${quoted(files.pid)}`;
}

export function ranFor(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 90) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 90 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const ENDING: Record<Exclude<JobStatus, "offered" | "running">, (job: Job) => string> = {
  finished: (job) => (job.exitCode === 0 ? "finished (exit code 0)" : `failed (exit code ${job.exitCode})`),
  killed: () => "was stopped before it ended",
  timed_out: (job) => `was stopped at its time limit of ${ranFor(job.timeoutS * 1000)}; its outcome is unknown, so check what it changed before running it again`,
  lost: () => "is no longer running and left no exit code; its outcome is unknown, so check what it changed before running it again",
};

/** Where a job stands, in words for the bot. */
export function jobReport(job: Job, tail: string, now: number): string {
  const head = `Job ${job.id} (${job.command})`;
  if (job.status === "offered") return `${head} has not been started: run the line you were given with your shell tool.`;
  const lines = tail.trim() ? `\nLast output:\n${tail.trimEnd()}` : "\nIt has printed nothing.";
  if (job.status === "running") return `${head} has been running for ${ranFor(now - (job.startedAt ?? job.offeredAt))}.${lines}`;
  return `${head} ${ENDING[job.status](job)} after ${ranFor((job.finishedAt ?? now) - (job.startedAt ?? job.offeredAt))}.${lines}`;
}

/** What starts the bot's next turn when jobs of its conversation ended. It is the host speaking, not the person. */
export function wakeText(reports: readonly string[]): string {
  return `[Perseva: background work you started has ended. This is not a message from the person.]\n\n${reports.join("\n\n")}\n\nCarry on with the work this was for.`;
}

/** What the bot is told when a job is offered. */
export function offerText(job: Job): string {
  return [
    `Job ${job.id} is ready to start. Run exactly this line with your shell tool, unchanged:`,
    "",
    jobLine(job),
    "",
    "It returns at once and the command keeps running. Then do whatever else you can in this turn. You are woken with its result when it ends; do not wait for it, sleep, or check it in a loop.",
  ].join("\n");
}

export const JOB_TOOLS: readonly ToolDefinition[] = [
  {
    name: "run_command",
    description: "Leave one command running after this step ends (a build, a test run). Gives a line to run with your shell tool; you are woken with the result.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["command"],
      properties: {
        command: { type: "string", description: "One command; no pipes or &&." },
        cwd: { type: "string", description: "Folder to run it in." },
        timeout_s: { type: "integer", description: "Stopped after this long. Default 1800." },
      },
    },
  },
  {
    name: "job",
    description: "Your background jobs: poll one, kill one, or list them.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["action"],
      properties: {
        action: { type: "string", enum: ["poll", "kill", "list"] },
        job_id: { type: "string" },
      },
    },
  },
];
