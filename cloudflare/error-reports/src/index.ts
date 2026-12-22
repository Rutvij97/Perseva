// Copyright (c) 2026 the Perseva authors.
// Where this edition's error reports arrive: a Worker on the maintainer's own Cloudflare account.
//
// POST /reports takes one report from an app, already scrubbed before it left.
// POST /api/bug-reports takes a report a person sent with @devs, in their own words, and answers with its id;
// POST /api/bug-reports/status tells the app that sent some what became of them.
// GET / lists what arrived, the failure on the most installs first, to whoever gives READER_PASSWORD as the password
// of the browser's own sign-in prompt: a secret in an address would be kept by logs and browser histories.
import { acceptBugReport, acceptReport, acceptStatusQuestion, basicPassword, BUG_REPORT_MAX_BYTES, page, REPORT_MAX_BYTES, type AcceptedReport, type BugRow, type FailureRow } from "../../../scripts/error-receiver-core.mjs";

export interface Env {
  DB: D1Database;
  READER_PASSWORD?: string;
  REPORT_LIMITER: RateLimit;
  READER_LIMITER: RateLimit;
}

/** Anyone can post a report: past this many rows new failures are refused, and what is already known still counts. */
export const ROWS_MAX = 200_000;
export const KEEP_DAYS = 180;
export const PAGE_ROWS = 500;
/** A person's report is thousands of characters, not hundreds: fewer are kept, and fewer shown. */
export const BUG_ROWS_MAX = 20_000;
export const BUG_PAGE_ROWS = 200;
/** A shorter password is treated as none: the list stays shut. */
export const PASSWORD_MIN = 12;
const DAY_MS = 86_400_000;

const SECURITY = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
};
const answer = (status: number, type: string, text: string, more: Record<string, string> = {}) =>
  new Response(text, { status, headers: { "content-type": type, ...SECURITY, ...more } });
const json = (status: number, body: unknown) => answer(status, "application/json", JSON.stringify(body));

async function digest(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Compares two secrets in the same time whatever they hold and however long they are. */
async function same(given: string, secret: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(given), digest(secret)]);
  let differs = 0;
  for (let at = 0; at < a.length; at++) differs |= a[at]! ^ b[at]!;
  return differs === 0;
}

const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
/** Who is asking, as a key for a limit: never the address itself. */
const sender = async (request: Request) => hex(await digest(request.headers.get("cf-connecting-ip") ?? "unknown")).slice(0, 32);

const readerPassword = (env: Env) => (typeof env.READER_PASSWORD === "string" && env.READER_PASSWORD.length >= PASSWORD_MIN ? env.READER_PASSWORD : "");

/** The body as text, or null once it is longer than a report may be: read in pieces so nothing larger is ever held. */
async function bounded(request: Request, most = REPORT_MAX_BYTES): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > most) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { whole.set(chunk, at); at += chunk.byteLength; }
  return new TextDecoder().decode(whole);
}

async function takeReport(request: Request, env: Env): Promise<Response> {
  if (!(await env.REPORT_LIMITER.limit({ key: await sender(request) })).success) return json(429, { error: "Too many reports." });
  const text = await bounded(request);
  if (text === null) return json(413, { error: "Too large." });
  let report: AcceptedReport | null = null;
  try { report = acceptReport(JSON.parse(text), Date.now()); } catch { /* not JSON */ }
  if (!report) return json(400, { error: "Not a report." });

  const known = await env.DB.prepare(
    "UPDATE reports SET times = times + ?, last_at = ?, message = ?, stack = ?, place = ?, name = ?, platform = ? WHERE id = ? AND install_id = ? AND version = ?",
  ).bind(report.newSince, report.receivedAt, report.message, JSON.stringify(report.stack), report.place, report.name, report.platform, report.id, report.installId, report.version).run();
  if (known.meta.changes > 0) return json(201, { ok: true });

  const rows = await env.DB.prepare("SELECT rows FROM kept WHERE one = 1").first<number>("rows");
  if ((rows ?? 0) >= ROWS_MAX) return json(507, { error: "The receiver is full." });
  // Two first reports of one failure from one install at once: the second finds the row there and adds to it.
  const added = await env.DB.prepare(
    "INSERT INTO reports (id, install_id, version, place, name, message, stack, platform, times, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) "
    + "ON CONFLICT (id, install_id, version) DO UPDATE SET times = times + excluded.times, last_at = excluded.last_at RETURNING first_at = last_at AS fresh",
  ).bind(report.id, report.installId, report.version, report.place, report.name, report.message, JSON.stringify(report.stack), report.platform, report.newSince, report.receivedAt, report.receivedAt).first<number>("fresh");
  if (added) await env.DB.prepare("UPDATE kept SET rows = rows + 1 WHERE one = 1").run();
  return json(201, { ok: true });
}

const parsed = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };

async function takeBugReport(request: Request, env: Env): Promise<Response> {
  if (!(await env.REPORT_LIMITER.limit({ key: await sender(request) })).success) return json(429, { error: "Too many reports. Try again in a minute.", retryAfter: 60 });
  const text = await bounded(request, BUG_REPORT_MAX_BYTES);
  if (text === null) return json(413, { error: "The report is larger than 600 KB." });
  const report = acceptBugReport(parsed(text), Date.now());
  if (!report) return json(400, { error: "That is not a report this receiver takes." });
  const rows = await env.DB.prepare("SELECT COUNT(*) AS rows FROM bug_reports").first<number>("rows");
  if ((rows ?? 0) >= BUG_ROWS_MAX) return json(507, { error: "The receiver is full." });
  const id = hex(crypto.getRandomValues(new Uint8Array(8)));
  await env.DB.prepare("INSERT INTO bug_reports (id, install_id, app_version, platform, description, diagnostics, contact, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, report.installId, report.appVersion, report.platform, report.description, report.diagnostics, report.contact, report.receivedAt).run();
  return json(201, { id });
}

/** What became of the reports one app sent. Only that app's own: the install's id goes with every id asked about. */
async function tellStatus(request: Request, env: Env): Promise<Response> {
  if (!(await env.REPORT_LIMITER.limit({ key: await sender(request) })).success) return json(429, { error: "Too many questions. Try again in a minute.", retryAfter: 60 });
  const text = await bounded(request);
  const question = text === null ? null : acceptStatusQuestion(parsed(text));
  if (!question) return json(400, { error: "That is not a question this receiver takes." });
  const known = new Map<string, { status: string; fixed_in: string | null }>();
  if (question.ids.length) {
    const found = await env.DB.prepare(`SELECT id, status, fixed_in FROM bug_reports WHERE install_id = ? AND id IN (${question.ids.map(() => "?").join(", ")})`)
      .bind(question.installId, ...question.ids).all<{ id: string; status: string; fixed_in: string | null }>();
    for (const row of found.results) known.set(row.id, row);
  }
  const release = (value: string | null | undefined) => (value && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value) ? value : null);
  return json(200, {
    reports: question.ids.map((id) => {
      const row = known.get(id);
      return { id, status: !row ? "unknown" : row.status === "fixed" ? "fixed" : "received", fixedIn: row?.status === "fixed" ? release(row.fixed_in) : null };
    }),
    notify: true,
  });
}

interface Bug { id: string; install_id: string; app_version: string; platform: string; description: string; diagnostics: string; contact: string; received_at: number; status: string; fixed_in: string | null }

export async function bugReports(env: Env): Promise<BugRow[]> {
  const found = await env.DB.prepare("SELECT * FROM bug_reports ORDER BY received_at DESC LIMIT ?").bind(BUG_PAGE_ROWS).all<Bug>();
  return found.results.map((row) => ({ id: row.id, installId: row.install_id, appVersion: row.app_version, platform: row.platform, description: row.description,
    diagnostics: row.diagnostics, contact: row.contact, receivedAt: row.received_at, status: row.status, fixedIn: row.fixed_in }));
}

interface Failure { id: string; place: string; name: string; message: string; stack: string; last_at: number; times: number; installs: number; versions: string | null }

/** One row for each failure across every install, with the words of its latest report. */
export async function failures(env: Env): Promise<FailureRow[]> {
  // SQLite gives the bare columns of an aggregate row from the row that holds its one MAX(): the latest report's.
  const found = await env.DB.prepare(
    "SELECT id, place, name, message, stack, MAX(last_at) AS last_at, SUM(times) AS times, COUNT(DISTINCT install_id) AS installs, GROUP_CONCAT(DISTINCT version) AS versions "
    + "FROM reports GROUP BY id ORDER BY installs DESC, times DESC, last_at DESC LIMIT ?",
  ).bind(PAGE_ROWS).all<Failure>();
  return found.results.map((row) => {
    let stack: unknown = [];
    try { stack = JSON.parse(row.stack); } catch { /* shown without */ }
    return {
      id: row.id, place: row.place, name: row.name, message: row.message,
      stack: Array.isArray(stack) ? stack.filter((line): line is string => typeof line === "string") : [],
      times: row.times, installs: row.installs, versions: (row.versions ?? "").split(",").filter(Boolean).sort(), lastAt: row.last_at,
    };
  });
}

async function showList(request: Request, env: Env): Promise<Response> {
  const password = readerPassword(env);
  const prompt = { "www-authenticate": 'Basic realm="error reports", charset="UTF-8"' };
  if (!password) return answer(503, "text/plain", "The list has no password yet, so it stays shut.");
  const given = basicPassword(request.headers.get("authorization"));
  if (!given) return answer(401, "text/plain", "Sign in to read the reports.", prompt);
  // Every try at the password counts, the right one too: a guesser gets twenty a minute, and so does the reader.
  if (!(await env.READER_LIMITER.limit({ key: await sender(request) })).success) return answer(429, "text/plain", "Too many tries. Wait a minute.");
  if (!(await same(given, password))) return answer(401, "text/plain", "Sign in to read the reports.", prompt);
  return answer(200, "text/html; charset=utf-8", page(await failures(env), await bugReports(env)));
}

/** Forgets what has not been seen again for KEEP_DAYS, and counts what is left. */
export async function tidy(env: Env, now = Date.now()): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM reports WHERE last_at < ?").bind(now - KEEP_DAYS * DAY_MS),
    env.DB.prepare("DELETE FROM bug_reports WHERE received_at < ?").bind(now - KEEP_DAYS * DAY_MS),
    env.DB.prepare("UPDATE kept SET rows = (SELECT COUNT(*) FROM reports) WHERE one = 1"),
  ]);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (request.method === "GET" && url.pathname === "/health") return json(200, { service: "perseva-error-reports", ready: Boolean(readerPassword(env)) });
      if (request.method === "GET" && url.pathname === "/") return await showList(request, env);
      if (request.method === "POST" && url.pathname === "/reports") return await takeReport(request, env);
      if (request.method === "POST" && url.pathname === "/api/bug-reports") return await takeBugReport(request, env);
      if (request.method === "POST" && url.pathname === "/api/bug-reports/status") return await tellStatus(request, env);
      return answer(404, "text/plain", "Not found.");
    } catch (error) {
      console.error(JSON.stringify({ message: "request failed", path: url.pathname, error: error instanceof Error ? error.message : String(error) }));
      return json(500, { error: "The receiver failed." });
    }
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    await tidy(env);
  },
} satisfies ExportedHandler<Env>;
