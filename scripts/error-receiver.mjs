#!/usr/bin/env node
// Copyright (c) 2026 the Perseva authors.
// Where this edition's error reports arrive, for whoever maintains it: one small server with no dependencies.
//
//   node scripts/error-receiver.mjs --dir ./error-reports --port 8787 --key <a long secret> [--behind-proxy]
//
// POST /reports takes one report from an app (the JSON the app's own list holds, scrubbed before it left), and appends
// it to <dir>/reports.ndjson. GET / shows what arrived, most frequent first, across every install, to whoever gives the
// secret as the password of the browser's own sign-in prompt (any user name): it is never part of an address, where a
// proxy's log or a browser's history would keep it. Put the server behind HTTPS (a reverse proxy or a tunnel), start it
// with --behind-proxy so each sender is counted by the address the proxy reports, and build the app with
// OMB_ERROR_REPORT_URL=https://<host>/reports.
import { createServer } from "node:http";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { timingSafeEqual } from "node:crypto";

import { acceptReport, basicPassword, page, REPORT_MAX_BYTES, REPORTS_PER_MINUTE, summarize } from "./error-receiver-core.mjs";

/** Anyone can post a report: past this much kept, new ones are refused until the maintainer has read and moved the file. */
export const REPORTS_FILE_MAX_BYTES = 200 * 1024 * 1024;
/** Senders remembered for the rate limit; past it the oldest minute's are forgotten first. */
export const SENDERS_REMEMBERED = 10_000;

export { acceptReport, basicPassword, page, REPORT_MAX_BYTES, REPORTS_PER_MINUTE, summarize } from "./error-receiver-core.mjs";

const sameKey = (given, key) => { const a = Buffer.from(String(given ?? "")), b = Buffer.from(key); return a.length === b.length && timingSafeEqual(a, b); };

export function createReceiver({ dir, key, now = Date.now, behindProxy = false, maxBytes = REPORTS_FILE_MAX_BYTES }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "reports.ndjson");
  const seen = new Map();
  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://receiver");
    const send = (status, type, text, more = {}) => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", ...more });
      res.end(text);
    };
    if (req.method === "GET" && url.pathname === "/") {
      if (!key || !sameKey(basicPassword(req.headers.authorization), key)) return send(401, "text/plain", "Sign in to read the reports.", { "www-authenticate": 'Basic realm="error reports", charset="UTF-8"' });
      return send(200, "text/html; charset=utf-8", page(summarize(existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [])));
    }
    if (req.method !== "POST" || url.pathname !== "/reports") return send(404, "text/plain", "Not found.");
    // Behind a proxy every request comes from the proxy: the sender is the last address the proxy itself added.
    const forwarded = behindProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)?.trim() : "";
    const from = forwarded || req.socket.remoteAddress || "", minute = Math.floor(now() / 60_000), tally = seen.get(from);
    if (tally?.minute === minute && tally.count >= REPORTS_PER_MINUTE) return send(429, "application/json", '{"error":"Too many reports."}');
    if (seen.size >= SENDERS_REMEMBERED) for (const [sender, one] of seen) if (one.minute !== minute || seen.size >= SENDERS_REMEMBERED) seen.delete(sender);
    seen.set(from, { minute, count: tally?.minute === minute ? tally.count + 1 : 1 });
    try { if (existsSync(file) && statSync(file).size >= maxBytes) return send(507, "application/json", '{"error":"The receiver is full."}'); } catch { /* a file that cannot be measured is written to as before */ }
    const chunks = []; let size = 0;
    req.on("data", (chunk) => { size += chunk.length; if (size > REPORT_MAX_BYTES) { send(413, "application/json", '{"error":"Too large."}'); req.destroy(); } else chunks.push(chunk); });
    req.on("end", () => {
      if (res.writableEnded) return;
      let report = null;
      try { report = acceptReport(JSON.parse(Buffer.concat(chunks).toString("utf8")), now()); } catch { /* not JSON */ }
      if (!report) return send(400, "application/json", '{"error":"Not a report."}');
      appendFileSync(file, `${JSON.stringify(report)}\n`, { mode: 0o600 });
      send(201, "application/json", '{"ok":true}');
    });
  });
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "")) {
  const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? fallback : process.argv[at + 1]; };
  const dir = arg("dir", "./error-reports"), port = Number(arg("port", "8787")), key = arg("key", process.env.ERROR_RECEIVER_KEY ?? "");
  if (key.length < 16) { console.error("Give --key (or ERROR_RECEIVER_KEY) of at least 16 characters: it is what opens the list."); process.exit(1); }
  createReceiver({ dir, key, behindProxy: process.argv.includes("--behind-proxy") }).listen(port, arg("host", "127.0.0.1"), () => console.log(`error receiver on ${arg("host", "127.0.0.1")}:${port}, keeping reports in ${dir}`));
}
