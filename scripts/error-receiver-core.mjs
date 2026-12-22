// Copyright (c) 2026 the Perseva authors.
// What a receiver of this edition's error reports does that is the same wherever it runs: on a computer of the
// maintainer's (scripts/error-receiver.mjs) or as a Worker (cloudflare/error-reports). Nothing here touches a disk or
// a network, and nothing needs Node.

export const REPORT_MAX_BYTES = 32 * 1024;
export const REPORTS_PER_MINUTE = 60;
const FIELDS = { id: 32, place: 16, name: 80, message: 400, version: 40, platform: 40, installId: 32 };

/** A report as it is kept: only the fields the app sends, each within its length. Null when it is not one. */
export function acceptReport(body, now = Date.now()) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const out = { receivedAt: now };
  for (const [field, max] of Object.entries(FIELDS)) {
    if (typeof body[field] !== "string" || !body[field] || body[field].length > max) return null;
    out[field] = body[field];
  }
  if (!/^[0-9a-f]{8,32}$/.test(out.id)) return null;
  const count = Number(body.count), newSince = Number(body.newSince);
  if (!Number.isInteger(count) || count < 1 || count > 1e9) return null;
  out.count = count;
  out.newSince = Number.isInteger(newSince) && newSince >= 1 && newSince <= count ? newSince : 1;
  out.stack = Array.isArray(body.stack) ? body.stack.filter((line) => typeof line === "string").slice(0, 8).map((line) => line.slice(0, 200)) : [];
  return out;
}

/** What arrived, one row for each failure: how often, on how many installs, in which versions, and when last. */
export function summarize(lines) {
  const byId = new Map();
  for (const line of lines) {
    let report;
    try { report = JSON.parse(line); } catch { continue; }
    if (!report || typeof report.id !== "string") continue;
    const row = byId.get(report.id) ?? { id: report.id, place: report.place, name: report.name, message: report.message, stack: report.stack ?? [], times: 0, installs: new Set(), versions: new Set(), lastAt: 0 };
    row.times += report.newSince ?? 1;
    row.installs.add(report.installId);
    row.versions.add(report.version);
    if (report.receivedAt >= row.lastAt) { row.lastAt = report.receivedAt; row.message = report.message; }
    byId.set(report.id, row);
  }
  return [...byId.values()].map((row) => ({ ...row, installs: row.installs.size, versions: [...row.versions].sort() })).sort((a, b) => b.installs - a.installs || b.times - a.times);
}

/** A report a person sent with @devs: their words, the bot's summary and the app's own facts, far longer than a failure. */
export const BUG_REPORT_MAX_BYTES = 600 * 1024;
export const BUG_REPORT_STATUS_MAX_IDS = 50;
const BUG_FIELDS = { installId: 64, appVersion: 40, platform: 40, description: 10_000, diagnostics: 262_144 };
const BUG_CONTACT_CHARS = 254;

/** A person's report as it is kept: only the fields the app sends, each within its length. Null when it is not one. */
export function acceptBugReport(body, now = Date.now()) {
  if (!body || typeof body !== "object" || Array.isArray(body) || body.source !== "bot") return null;
  const out = { receivedAt: now };
  for (const [field, max] of Object.entries(BUG_FIELDS)) {
    if (typeof body[field] !== "string" || body[field].length > max) return null;
    out[field] = body[field];
  }
  if (!out.installId || !out.description.trim()) return null;
  const contact = [body.contactEmail, body.contact].find((value) => typeof value === "string" && value.trim());
  out.contact = contact ? contact.trim().slice(0, BUG_CONTACT_CHARS) : "";
  return out;
}

/** The ids an app asks about, each one a report id's shape; null when the question is not one. */
export function acceptStatusQuestion(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.installId !== "string" || !body.installId || body.installId.length > BUG_FIELDS.installId) return null;
  if (!Array.isArray(body.ids) || body.ids.length > BUG_REPORT_STATUS_MAX_IDS) return null;
  const ids = body.ids.filter((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id));
  return ids.length === body.ids.length ? { installId: body.installId, ids } : null;
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const minute = (at) => new Date(at).toISOString().slice(0, 16).replace("T", " ");

/** People's own reports first, newest first, then the failures. */
export function page(rows, bugs = []) {
  const said = bugs.map((bug) => `<tr><td>${minute(bug.receivedAt)}</td><td>${escapeHtml(bug.id)}<br>${escapeHtml(bug.status)}${bug.fixedIn ? ` in ${escapeHtml(bug.fixedIn)}` : ""}</td><td>${escapeHtml(bug.appVersion)}<br>${escapeHtml(bug.platform)}</td><td><div class="said">${escapeHtml(bug.description)}</div>${bug.contact ? `<p>Reply to: ${escapeHtml(bug.contact)}</p>` : ""}<details><summary>What the app added</summary><pre>${escapeHtml(bug.diagnostics)}</pre></details></td></tr>`).join("");
  const body = rows.map((row) => `<tr><td>${row.installs}</td><td>${row.times}</td><td>${escapeHtml(row.place)}</td><td><b>${escapeHtml(row.name)}</b>: ${escapeHtml(row.message)}<pre>${escapeHtml(row.stack.join("\n"))}</pre></td><td>${escapeHtml(row.versions.join(", "))}</td><td>${minute(row.lastAt)}</td></tr>`).join("");
  return `<!doctype html><meta charset="utf-8"><title>Perseva reports</title><style>body{font:14px system-ui;margin:24px;color:#1c1d20}table{border-collapse:collapse;width:100%;margin-bottom:32px}td,th{border-bottom:1px solid #ddd;padding:8px;text-align:left;vertical-align:top}pre{margin:6px 0 0;color:#666;font-size:12px;white-space:pre-wrap}.said{white-space:pre-wrap}</style>`
    + `<h1>Reports people sent</h1><p>${bugs.length} shown, newest first.</p><table><tr><th>When (UTC)</th><th>Report</th><th>App</th><th>What they said</th></tr>${said}</table>`
    + `<h1>Failures the app saw</h1><p>${rows.length} different failures.</p><table><tr><th>Installs</th><th>Times</th><th>Where</th><th>What</th><th>Versions</th><th>Last (UTC)</th></tr>${body}</table>`;
}

/** The password of an HTTP Basic sign-in, whatever the user name; "" when there is none. */
export function basicPassword(header) {
  const found = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(String(header ?? ""));
  if (!found) return "";
  let text;
  try { text = new TextDecoder().decode(Uint8Array.from(atob(found[1]), (char) => char.charCodeAt(0))); } catch { return ""; }
  const colon = text.indexOf(":");
  return colon === -1 ? "" : text.slice(colon + 1);
}
