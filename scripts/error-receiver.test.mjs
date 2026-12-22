// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createErrorReports } from "../server/core-host/error-reports.ts";
import { acceptReport, basicPassword, createReceiver, REPORT_MAX_BYTES, REPORTS_PER_MINUTE, summarize } from "./error-receiver.mjs";

const KEY = "a-long-secret-for-the-list";
const open = [];
const signedIn = (key = KEY, user = "anyone") => ({ headers: { authorization: `Basic ${Buffer.from(`${user}:${key}`).toString("base64")}` } });
async function receiver(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "perseva-receiver-"));
  const server = createReceiver({ dir, key: KEY, ...options });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  open.push(server);
  return { dir, url: `http://127.0.0.1:${server.address().port}` };
}
afterEach(async () => { await Promise.all(open.splice(0).map((server) => new Promise((resolve) => server.close(resolve)))); });

const report = { id: "0123456789abcdef", place: "turn", name: "TypeError", message: "x is not a function", stack: ["at f (server/x.ts:1:1)"], count: 3, newSince: 3, firstAt: 1, lastAt: 2, version: "0.1.153", platform: "darwin", installId: "aaaaaaaaaaaaaaaa" };

describe("the error receiver", () => {
  it("keeps only what a report is made of, and refuses what is not one", () => {
    expect(acceptReport({ ...report, extra: "a conversation", stack: ["a", 7, "b".repeat(500)] }, 99)).toEqual({ receivedAt: 99, id: report.id, place: "turn", name: "TypeError", message: report.message, version: "0.1.153", platform: "darwin", installId: report.installId, count: 3, newSince: 3, stack: ["a", "b".repeat(200)] });
    for (const bad of [null, [], "x", { ...report, id: "not hex" }, { ...report, message: "m".repeat(401) }, { ...report, count: 0 }, { ...report, name: 5 }, { ...report, installId: "" }]) expect(acceptReport(bad)).toBeNull();
  });

  it("takes a report from the app itself, end to end, and shows it only to whoever has the key", async () => {
    const r = await receiver();
    const reports = createErrorReports({ file: join(mkdtempSync(join(tmpdir(), "perseva-app-")), "error-reports.json"), version: "0.1.153", platform: "darwin", installId: () => "bbbbbbbbbbbbbbbb", home: "/Users/ada", user: "ada", receiver: () => `${r.url}/reports` });
    reports.setSending(true);
    const failure = new RangeError("cannot open /Users/ada/secret-plan.md");
    reports.note(failure, "turn");
    reports.note(failure, "turn");
    expect(await reports.flush()).toBe(1);
    const kept = readFileSync(join(r.dir, "reports.ndjson"), "utf8");
    expect(kept).toContain("RangeError");
    // What arrives is the failure's shape: that a file could not be opened, never which.
    expect(kept).toContain("cannot open <path>");
    expect(kept).not.toContain("secret-plan");
    expect(kept).not.toContain("ada");
    // The person's own list still says which file, for them alone.
    expect(reports.recent()[0].message).toBe("cannot open ~/secret-plan.md");
    const asked = await fetch(`${r.url}/`);
    expect(asked.status).toBe(401);
    expect(asked.headers.get("www-authenticate")).toContain("Basic");
    expect(await asked.text()).not.toContain("RangeError");
    // The secret opens the list only as the password of the sign-in, never as part of the address.
    expect((await fetch(`${r.url}/?key=${KEY}`)).status).toBe(401);
    expect((await fetch(`${r.url}/`, signedIn("wrong"))).status).toBe(401);
    expect((await fetch(`${r.url}/`, { headers: { authorization: `Bearer ${KEY}` } })).status).toBe(401);
    const shown = await fetch(`${r.url}/`, signedIn());
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-security-policy")).toContain("default-src 'none'");
    const page = await shown.text();
    expect(page).toContain("RangeError");
    expect(page).toContain("1 different failures");
  });

  it("reads the password of a sign-in whatever the user name, and nothing from anything else", () => {
    const basic = (text) => `Basic ${Buffer.from(text).toString("base64")}`;
    expect(basicPassword(basic("ada:the secret"))).toBe("the secret");
    expect(basicPassword(basic(":only a password"))).toBe("only a password");
    expect(basicPassword(basic("a:b:c"))).toBe("b:c");
    for (const not of [undefined, "", "Bearer abc", basic("no colon"), "Basic !!!"]) expect(basicPassword(not)).toBe("");
  });

  it("refuses new reports once what it keeps has reached its limit", async () => {
    const r = await receiver({ maxBytes: 300 });
    const post = () => fetch(`${r.url}/reports`, { method: "POST", body: JSON.stringify(report) });
    expect((await post()).status).toBe(201);
    expect((await post()).status).toBe(201);
    expect((await post()).status).toBe(507);
    expect(readFileSync(join(r.dir, "reports.ndjson"), "utf8").trim().split("\n")).toHaveLength(2);
  });

  it("counts each sender by the address its proxy reports, when told it is behind one", async () => {
    let at = 0;
    const r = await receiver({ behindProxy: true, now: () => at });
    const post = (sender) => fetch(`${r.url}/reports`, { method: "POST", headers: { "x-forwarded-for": `203.0.113.9, ${sender}` }, body: JSON.stringify(report) });
    for (let sent = 0; sent < REPORTS_PER_MINUTE; sent++) expect((await post("198.51.100.1")).status).toBe(201);
    expect((await post("198.51.100.1")).status).toBe(429);
    // Another sender through the same proxy is not held back by the first, and a new minute lets the first in again.
    expect((await post("198.51.100.2")).status).toBe(201);
    at = 60_000;
    expect((await post("198.51.100.1")).status).toBe(201);
  });

  it("refuses what is too large or not a report, and answers nothing else", async () => {
    const r = await receiver();
    const post = (body) => fetch(`${r.url}/reports`, { method: "POST", body });
    expect((await post("not json")).status).toBe(400);
    expect((await post(JSON.stringify({ hello: "world" }))).status).toBe(400);
    expect((await post(JSON.stringify({ ...report, message: "<script>alert(1)</script>" }))).status).toBe(201);
    const page = await (await fetch(`${r.url}/`, signedIn())).text();
    expect(page).toContain("&lt;script&gt;alert");
    expect(page).not.toContain("<script>alert");
    const large = await post(JSON.stringify({ ...report, stack: ["x".repeat(REPORT_MAX_BYTES)] })).catch(() => ({ status: 413 }));
    expect(large.status).toBe(413);
    expect((await fetch(`${r.url}/reports`)).status).toBe(404);
    expect((await fetch(`${r.url}/anything`, { method: "POST" })).status).toBe(404);
  });

  it("adds up one failure across installs and versions, the most widespread first", () => {
    const line = (extra) => JSON.stringify({ ...report, receivedAt: 5, ...extra });
    const rows = summarize([line({}), line({ installId: "cccccccccccccccc", version: "0.1.154", newSince: 2, receivedAt: 9 }), line({ id: "ffffffffffffffff", name: "Other", newSince: 50 }), "not json"]);
    expect(rows.map((row) => [row.id, row.installs, row.times])).toEqual([[report.id, 2, 5], ["ffffffffffffffff", 1, 50]]);
    expect(rows[0].versions).toEqual(["0.1.153", "0.1.154"]);
    expect(rows[0].lastAt).toBe(9);
  });
});
