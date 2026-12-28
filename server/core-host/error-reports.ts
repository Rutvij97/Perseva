// Copyright (c) 2026 the Perseva authors.
// Major errors, kept for the person whose app it is and sent to whoever maintains this edition unless they say no.
//
// What a report holds: what went wrong (an error's name, its message and the top of its stack), where in the app, how
// often, and which version on which platform. Never a conversation, never a file, never a name: paths lose the home
// folder, secrets are masked, and a message is cut short. Sending is on until the owner switches it off, and only a
// built app has anywhere to send to: a server run from source keeps its list on its own disk.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";

import { writeFileAtomic } from "../atomic.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";

/** Where this edition's reports go: the maintainer's own receiver. */
export const ERROR_REPORT_URL: string = "https://perseva-error-reports.rutvij.workers.dev/reports";

/** The receiver this server sends to, or "" for none. PSV_ERROR_REPORTS=off stops sending whatever else is set;
 *  PSV_ERROR_REPORT_URL names another receiver (or, empty, none); otherwise a built server uses this edition's and a
 *  server run from source, as in development and every test, has none. */
export function errorReportReceiver(environment: NodeJS.ProcessEnv = process.env, built = !import.meta.url.endsWith(".ts")): string {
  if (/^(off|0|false|no)$/i.test(environment.PSV_ERROR_REPORTS?.trim() ?? "")) return "";
  const named = environment.PSV_ERROR_REPORT_URL;
  return named !== undefined ? named.trim() : built ? ERROR_REPORT_URL : "";
}
export const ERROR_REPORTS_KEPT = 100;
export const ERROR_REPORTS_SENT_PER_DAY = 20;
const MESSAGE_CHARS = 400, SHAPE_CHARS = 200, STACK_LINES = 8, STACK_LINE_CHARS = 200, DAY_MS = 86_400_000;

/** `bot`: one of the app's own tools refused or failed a bot, so the bot could not do what it was asked. */
export type ErrorPlace = "server" | "turn" | "browser" | "desktop" | "bot";

export interface ErrorReport {
  /** The same failure has the same id on every computer: its name and where in the code it came from. */
  id: string;
  place: ErrorPlace;
  name: string;
  message: string;
  stack: string[];
  count: number;
  firstAt: number;
  lastAt: number;
  version: string;
  platform: string;
  /** How many of `count` the receiver has been told about. */
  sent: number;
}

/** `send` is the owner's own choice once `chose` is set; until then it is on. */
/** `since`: when this install could first have sent, kept until the owner chooses. */
interface Kept { send: boolean; chose?: true; since?: number; reports: ErrorReport[]; sentOn?: { day: number; count: number } }

export interface ErrorReportsOptions {
  file: string;
  version: string;
  platform: string;
  installId(): string;
  now?: () => number;
  /** The receiver, or "" for none. Left out, there is none. */
  receiver?: () => string;
  fetch?: typeof fetch;
  /** Masks secrets the app knows of; the home folder and the account name are removed here whatever this does. */
  redact?: (text: string) => string;
  home?: string;
  user?: string;
  log?: (line: string) => void;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A line of an error with nothing in it that says whose computer this is. */
export function scrubErrorText(text: string, who: { home: string; user: string; redact?: (text: string) => string }): string {
  let out = who.redact ? who.redact(text) : text;
  if (who.home) out = out.replace(new RegExp(escape(who.home), "g"), "~");
  out = out.replace(/\/(Users|home)\/[^/\s:"')]+/g, "/$1/~").replace(/[A-Za-z]:\\Users\\[^\\\s:"')]+/g, "C:\\Users\\~");
  if (who.user && who.user.length >= 3) out = out.replace(new RegExp(`\\b${escape(who.user)}\\b`, "g"), "~");
  // An address with a sign-in in it, a long token, an e-mail address: none belong in a report.
  out = out.replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, "$1…@").replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, "…@…").replace(/\b[A-Za-z0-9_-]{32,}\b/g, "…");
  return out;
}

/** What an error's message says once everything particular to one person's work is taken out of it: web addresses,
 * anything in quotes, file paths and numbers. "Navigation to https://intranet.example/q3 failed: 404" and the same of
 * any other address are one shape. This, not the message, is what leaves the computer, and what tells two failures
 * with no stack apart. */
export function errorShape(message: string): string {
  return message
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>)\]]+/gi, "<address>")
    .replace(/"[^"\n]{0,400}"|`[^`\n]{0,400}`|(?<![A-Za-z0-9])'[^'\n]{0,400}'(?![A-Za-z0-9])/g, "<text>")
    // A folder's name may have spaces in it, so a path runs to the end of its clause, not to the next space.
    .replace(/(?<![\w:<])(?:~|\.{1,2}|[A-Za-z]:)?[\\/](?=[^\s\\/])[^\n]*?(?=:\s|;\s|,\s|\s\(|\)|$)/g, "<path>")
    // A bare file name, and the capitalised or numbered words before it that are likely part of it ("Acme Offer 2026.pdf").
    .replace(/(?<![\w<])\w[\w.-]{0,80}?\.(?:md|txt|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|png|jpe?g|gif|zip|html?|key|pem|env|sql|db|log)\b/gi, "<file>")
    .replace(/(?:\b[A-Z0-9][\w.-]{0,40}\s){1,6}<file>/g, "<file>")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ").trim().slice(0, SHAPE_CHARS);
}

const NODE_CODE = /\bE(?:ACCES|NOENT|EXIST|PERM|BUSY|PIPE|INVAL|ISDIR|NOTDIR|NOTEMPTY|MFILE|NOSPC|TIMEDOUT|ABORTED|ADDRINUSE|AI_AGAIN|NOTFOUND|CONN[A-Z]{3,10}|HOSTUNREACH|NETUNREACH)\b/;
const HTTP_STATUS = /\b(?:HTTP|status(?: code)?)[ :]{1,2}([1-5]\d\d)\b/i;

/** The system error code or HTTP status in a message, and nothing else of it. */
export function failureCode(message: string): string {
  const status = HTTP_STATUS.exec(message)?.[1];
  return NODE_CODE.exec(message)?.[0] ?? (status ? `HTTP ${status}` : "no code");
}

/** A stack line as it is sent: where in this app's own code, or that it was outside it; never a folder of the person's. */
export function sentFrame(line: string): string {
  const inApp = frameKey(line);
  if (inApp !== line) return inApp.slice(0, STACK_LINE_CHARS);
  if (/^at (?:[^\s(]+ \()?(?:node:|<anonymous>|native\b)/.test(line)) return line.slice(0, STACK_LINE_CHARS);
  const open = line.indexOf("(");
  return `${open > 0 ? line.slice(0, open).trimEnd().slice(0, 80) : "at"} (outside the app)`;
}

function partsOf(error: unknown): { name: string; message: string; stack: string[] } {
  // A failure the app names itself, with no stack of its own worth keeping: { name, message }.
  if (error && typeof error === "object" && !(error instanceof Error) && typeof (error as { message?: unknown }).message === "string") {
    const named = error as { name?: unknown; message: string };
    return { name: typeof named.name === "string" && named.name ? named.name.slice(0, 80) : "Error", message: named.message, stack: [] };
  }
  if (error instanceof Error) {
    const lines = (error.stack ?? "").split("\n").slice(1).map((line) => line.trim()).filter((line) => line.startsWith("at "));
    return { name: error.name || "Error", message: error.message, stack: lines };
  }
  return { name: "Error", message: typeof error === "string" ? error : (() => { try { return JSON.stringify(error) ?? String(error); } catch { return String(error); } })(), stack: [] };
}

/** Where in this app's own code a stack line points, without the folders above it or the line's column. A page's
 * bundled files are one long line each, so there the column is what says where. */
const frameKey = (line: string) => line
  .replace(/\(?(?:file:\/\/)?[^()\s]*?\/((?:server|core|shared|electron|src|node_modules)\/[^():\s]+):(\d+):\d+\)?/, "$1:$2")
  .replace(/\(?[a-z][a-z0-9+.-]*:\/\/[^()\s/]*\/(assets\/[\w.-]+\.js):(\d+):(\d+)\)?/, "$1:$2:$3");

/** The app's own tools as each engine names them: Claude `mcp__agents__x`, ACP engines `agents__x`, the chat runtime and Pi
 * `agents_x`. Codex gives them no prefix, so its failures cannot be told from its own tools' and are not counted here. */
const OWN_TOOL = /^(?:mcp__agents__|agents__|agents_)([a-z0-9_]{1,60})$/;

/** A call to one of the app's own tools that was refused or failed, as the conversation records it; null for any other
 * line. A bot's own command that exits non-zero (in its shell, or on its desktop through vm_exec), a page that will not
 * load and a tool of a server the person added are the bot's work going wrong, not the app's. The tool's name tells the
 * failures apart; of what it answered only an error code goes out. */
export function ownToolFailure(line: { kind?: string; tool?: { name?: unknown; ok?: unknown; output?: unknown } }): { name: string; message: string } | null {
  const tool = line.kind === "activity" ? line.tool : undefined;
  const own = tool && tool.ok === false && typeof tool.name === "string" ? OWN_TOOL.exec(tool.name) : null;
  if (!own) return null;
  const answer = typeof tool!.output === "string" ? tool!.output.trim() : "";
  if (own[1] === "vm_exec" && /^(exit code \d+|The command was stopped)/.test(answer)) return null;
  return { name: `A bot's tool failed: ${own[1]}`, message: answer || "It gave no answer." };
}

export function errorId(place: ErrorPlace, name: string, message: string, stack: readonly string[]): string {
  const where = stack.slice(0, 3).map(frameKey).join("|") || errorShape(message);
  return createHash("sha256").update(`${place}\n${name}\n${where}`).digest("hex").slice(0, 16);
}

export interface ErrorReports {
  /** Counts a failure. Returns what was kept, or null when the error was not worth keeping. */
  note(error: unknown, place: ErrorPlace): ErrorReport | null;
  recent(): ErrorReport[];
  sending(): boolean;
  /** Whether the owner has been told that reports are sent, and decided. */
  chose(): boolean;
  setSending(on: boolean): void;
  /** Whether this edition names somewhere for reports to go. */
  hasReceiver(): boolean;
  /** Sends what the receiver has not been told, when sending is on and there is a receiver. Never throws. */
  flush(): Promise<number>;
  forget(): void;
}

export function createErrorReports(options: ErrorReportsOptions): ErrorReports {
  const now = options.now ?? Date.now;
  const who = { home: options.home ?? homedir(), user: options.user ?? (() => { try { return userInfo().username; } catch { return ""; } })(), redact: options.redact };
  const receiver = () => (options.receiver?.() ?? "").trim();
  const usable = (url: string) => url.startsWith("https://") || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(url);

  const read = (): Kept => {
    try {
      if (!existsSync(options.file)) return { send: true, reports: [] };
      const raw = JSON.parse(readFileSync(options.file, "utf8")) as Partial<Kept>;
      const whole = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
      // The file is the person's own and may have been edited: a report that is not one is dropped, not trusted.
      const reports = Array.isArray(raw.reports) ? raw.reports.filter((one) => one && typeof one.id === "string" && typeof one.name === "string" && typeof one.message === "string"
        && Array.isArray(one.stack) && one.stack.every((line) => typeof line === "string") && whole(one.count) && whole(one.sent) && whole(one.firstAt) && whole(one.lastAt)) : [];
      return { ...(raw.chose === true ? { send: raw.send === true, chose: true as const } : { send: true }), reports, ...(raw.sentOn && whole(raw.sentOn.day) && whole(raw.sentOn.count) ? { sentOn: { day: raw.sentOn.day, count: raw.sentOn.count } } : {}),
        ...(raw.chose !== true && whole(raw.since) ? { since: raw.since } : {}) };
    } catch {
      // A list that cannot be read cannot say what the owner chose: nothing is sent until they choose again.
      return { send: false, chose: true, reports: [] };
    }
  };
  let kept = read();
  let flushing = false;
  const save = () => {
    try { mkdirSync(dirname(options.file), { recursive: true, mode: 0o700 }); writeFileAtomic(options.file, JSON.stringify(kept), { mode: 0o600 }); }
    catch (error) { options.log?.(`[error-reports] could not save: ${error instanceof Error ? error.message : String(error)}`); }
  };
  // Nothing leaves before the owner has read the notice and chosen, or a day has passed with nobody there to read it.
  if (!kept.chose && kept.since === undefined) { kept.since = now(); save(); }
  const unread = () => !kept.chose && now() - (kept.since ?? now()) < DAY_MS;

  return {
    note(error, place) {
      const raw = partsOf(error);
      const message = scrubErrorText(raw.message, who).replace(/\s+/g, " ").trim().slice(0, MESSAGE_CHARS);
      const stack = raw.stack.slice(0, STACK_LINES).map((line) => scrubErrorText(line, who).slice(0, STACK_LINE_CHARS));
      if (!message && !stack.length) return null;
      const id = errorId(place, raw.name, message, stack);
      const at = now();
      const known = kept.reports.find((one) => one.id === id);
      if (known) {
        known.count++;
        known.lastAt = at;
        known.message = message;
        known.version = options.version;
      } else {
        kept.reports.unshift({ id, place, name: raw.name, message, stack, count: 1, firstAt: at, lastAt: at, version: options.version, platform: options.platform, sent: 0 });
      }
      kept.reports.sort((a, b) => b.lastAt - a.lastAt);
      kept.reports = kept.reports.slice(0, ERROR_REPORTS_KEPT);
      save();
      return kept.reports.find((one) => one.id === id) ?? null;
    },
    recent: () => kept.reports.map((one) => ({ ...one, stack: [...one.stack] })),
    sending: () => kept.send,
    chose: () => kept.chose === true,
    setSending(on) { kept.send = on; kept.chose = true; delete kept.since; save(); },
    hasReceiver: () => usable(receiver()),
    async flush() {
      const url = receiver();
      // One send at a time: the timer and a fresh failure both call this, and two at once would send a failure twice.
      if (!kept.send || !usable(url) || flushing || unread()) return 0;
      flushing = true;
      try {
      const day = Math.floor(now() / DAY_MS);
      if (kept.sentOn?.day !== day) kept.sentOn = { day, count: 0 };
      let told = 0;
      for (const report of kept.reports) {
        if (report.sent >= report.count) continue;
        if (kept.sentOn.count >= ERROR_REPORTS_SENT_PER_DAY) break;
        try {
          // The list on the person's disk keeps the message for them to read; what is sent is its shape and where in the app.
          const { sent: _sent, ...rest } = report;
          const counted = report.count; // a failure that happens again while this is being sent is told next time
          // What one of the app's own tools answered a bot is in the app's words about the person's work ("No bot named …"),
          // and taking out patterns leaves plain names in: only its code goes, and the tool's name is already the report's.
          const code = report.place === "bot" ? failureCode(report.message) : null;
          const body = { ...rest, ...(code === null ? {} : { id: errorId("bot", report.name, code, []) }), message: code ?? (errorShape(report.message) || report.name), stack: report.stack.map(sentFrame) };
          const response = await (options.fetch ?? fetch)(url, {
            method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000),
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ ...body, installId: options.installId(), newSince: report.count - report.sent }),
          });
          await response.body?.cancel().catch(() => {});
          if (!response.ok) break;
          report.sent = counted;
          kept.sentOn.count++;
          told++;
        } catch {
          break;
        }
      }
      if (told) save();
      return told;
      } finally { flushing = false; }
    },
    forget() { kept = { send: kept.send, ...(kept.chose ? { chose: true as const } : {}), reports: [] }; save(); },
  };
}

export const errorReportsFile = (dataDir: string): string => join(dataDir, "core", "error-reports.json");

/** A name for this install that says nothing about it: the receiver can count installs, not find one. A bug report can
 * carry its writer's email address, so it has a name of its own (`purpose`) that cannot be matched to the error reports'. */
export function installIdOf(dataDir: string, purpose: "perseva-errors" | "perseva-bug-reports" = "perseva-errors"): string {
  try { return createHash("sha256").update(`${purpose}\n${readFileSync(join(dataDir, "environment-id"), "utf8").trim()}`).digest("hex").slice(0, 16); }
  catch { return "unknown"; }
}

let watched: ErrorReports | null = null;
let watching = false;
/** Counts whatever ends the server process. The monitor only watches: Node still ends the process as it would have. */
export function watchProcessFailures(reports: ErrorReports, target: Pick<NodeJS.Process, "on"> = process): void {
  watched = reports;
  if (watching) return;
  watching = true;
  target.on("uncaughtExceptionMonitor", (error: unknown) => { try { watched?.note(error, "server"); } catch { /* never add a failure to a failure */ } });
}

const PATH = "/api/harness/errors";
export const CLIENT_REPORTS_PER_WINDOW = 30;
export const CLIENT_REPORT_WINDOW_MS = 10 * 60_000;
const CLIENT_NAME_CHARS = 80, CLIENT_MESSAGE_CHARS = 2_000, CLIENT_STACK_LINES = 30, CLIENT_STACK_LINE_CHARS = 400;

/** A failure the app's page or its desktop shell saw, as they report it: bounded, and only the two places they are.
 * Null for anything else. What it says is scrubbed like any other report before it is kept. */
export function clientReport(body: unknown): { place: "browser" | "desktop"; error: Error } | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { place, name, message, stack } = body as Record<string, unknown>;
  if (place !== "browser" && place !== "desktop") return null;
  if (typeof message !== "string" || (name !== undefined && typeof name !== "string")) return null;
  if (stack !== undefined && !(Array.isArray(stack) && stack.every((line) => typeof line === "string"))) return null;
  const lines = ((stack as string[] | undefined) ?? []).slice(0, CLIENT_STACK_LINES).map((line) => line.trim().slice(0, CLIENT_STACK_LINE_CHARS)).filter((line) => line.startsWith("at "));
  if (!message.trim() && !lines.length) return null;
  const error = new Error(message.slice(0, CLIENT_MESSAGE_CHARS));
  error.name = name?.trim().slice(0, CLIENT_NAME_CHARS) || "Error";
  error.stack = [`${error.name}: ${error.message}`, ...lines.map((line) => `    ${line}`)].join("\n");
  return { place, error };
}

/** Sends what is waiting soon after the server starts, so a failure that ended the last run is told, and then now and
 * again. Returns how to stop. */
export function sendErrorReportsRegularly(reports: Pick<ErrorReports, "flush">, timing: { first?: number; every?: number } = {}): () => void {
  const first = setTimeout(() => void reports.flush(), timing.first ?? 60_000);
  const again = setInterval(() => void reports.flush(), timing.every ?? 3_600_000);
  first.unref?.();
  again.unref?.();
  return () => { clearTimeout(first); clearInterval(again); };
}

/** The owner reads what went wrong on their own install, clears it, and decides whether it is sent on. Any signed-in
 * device may add to it what its own page or shell saw fail (`POST`): it reads nothing back.
 * Security invariant: a posted report is bounded in size and number, and is scrubbed before it is kept or sent. */
export function createErrorReportRoutes(deps: { owner(auth: RequestAuth): boolean; refusal: string; reports: ErrorReports; noted?: () => void; now?: () => number }): RouteHandler {
  const view = () => ({ sending: deps.reports.sending(), chose: deps.reports.chose(), hasReceiver: deps.reports.hasReceiver(), reports: deps.reports.recent() });
  const now = deps.now ?? Date.now;
  let window = { since: 0, count: 0 };
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== PATH || !["GET", "PATCH", "DELETE", "POST"].includes(method)) return PASS;
    if (method === "POST") {
      if (now() - window.since >= CLIENT_REPORT_WINDOW_MS) window = { since: now(), count: 0 };
      if (window.count >= CLIENT_REPORTS_PER_WINDOW) return json(res, 429, { error: "Too many reports for now.", code: "too-many" });
      const report = clientReport(await readBody(req));
      if (!report) return json(res, 400, { error: "Give place (browser or desktop), message and an optional name and stack.", code: "not-a-report" });
      window.count++;
      deps.reports.note(report.error, report.place);
      deps.noted?.();
      return json(res, 202, { ok: true });
    }
    if (!deps.owner(auth)) return json(res, 403, { error: deps.refusal });
    if (method === "GET") return json(res, 200, view());
    if (method === "DELETE") { deps.reports.forget(); return json(res, 200, view()); }
    const body = (await readBody(req)) as Record<string, unknown> | null;
    if (!body || typeof body.sending !== "boolean" || Object.keys(body).length !== 1) return json(res, 400, { error: "Give sending: true or false.", code: "unknown-setting" });
    deps.reports.setSending(body.sending);
    if (body.sending) void deps.reports.flush();
    return json(res, 200, view());
  };
}
