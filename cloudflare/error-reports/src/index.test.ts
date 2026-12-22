// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { fakeD1 } from "../../testing/fake-d1";
import worker, { bugReports, failures, KEEP_DAYS, PASSWORD_MIN, ROWS_MAX, tidy, type Env } from "./index";

const PASSWORD = "a reader's long password";
const DAY = 86_400_000;

function setUp(options: { password?: string | null; reportsAllowed?: () => boolean; readsAllowed?: () => boolean } = {}) {
  const d1 = fakeD1(new URL("../migrations/", import.meta.url));
  const limited: string[] = [];
  const limiter = (name: string, allowed: () => boolean = () => true) => ({ limit: async ({ key }: { key: string }) => { limited.push(`${name}:${key}`); return { success: allowed() }; } });
  const env = {
    DB: d1.D1 as unknown as D1Database,
    ...(options.password === null ? {} : { READER_PASSWORD: options.password ?? PASSWORD }),
    REPORT_LIMITER: limiter("report", options.reportsAllowed),
    READER_LIMITER: limiter("reader", options.readsAllowed),
  } as unknown as Env;
  const ask = (path: string, init: RequestInit & { from?: string } = {}) => {
    const headers = new Headers(init.headers);
    headers.set("cf-connecting-ip", init.from ?? "203.0.113.7");
    return worker.fetch(new Request(`https://reports.example${path}`, { ...init, headers }), env);
  };
  const post = (body: unknown, from?: string) => ask("/reports", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json" }, ...(from ? { from } : {}) });
  const read = (password: string | null = PASSWORD, path = "/") => ask(path, password === null ? {} : { headers: { authorization: `Basic ${btoa(`reader:${password}`)}` } });
  return { env, ask, post, read, rows: d1.rows, limited };
}

const report = (more: Record<string, unknown> = {}) => ({
  id: "0123456789abcdef", place: "server", name: "TypeError", message: "Cannot read properties of <text>", version: "0.1.153", platform: "darwin",
  installId: "aaaaaaaaaaaaaaaa", count: 3, newSince: 3, stack: ["at run (server/index.ts:10)"], ...more,
});

describe("the error-report receiver", () => {
  it("says it is ready only once it has a password long enough to keep the list shut", async () => {
    expect(await (await setUp().ask("/health")).json()).toEqual({ service: "perseva-error-reports", ready: true });
    expect(await (await setUp({ password: null }).ask("/health")).json()).toMatchObject({ ready: false });
    expect(await (await setUp({ password: "x".repeat(PASSWORD_MIN - 1) }).ask("/health")).json()).toMatchObject({ ready: false });
  });

  it("keeps a report, adds to it when the same install tells of it again, and counts installs apart", async () => {
    const w = setUp();
    expect((await w.post(report())).status).toBe(201);
    expect((await w.post(report({ count: 5, newSince: 2, message: "Cannot read properties of <text> (reading <text>)" }))).status).toBe(201);
    expect((await w.post(report({ installId: "bbbbbbbbbbbbbbbb", count: 1, newSince: 1, version: "0.1.154" }))).status).toBe(201);
    expect(w.rows("SELECT install_id, version, times FROM reports ORDER BY install_id")).toEqual([
      { install_id: "aaaaaaaaaaaaaaaa", version: "0.1.153", times: 5 },
      { install_id: "bbbbbbbbbbbbbbbb", version: "0.1.154", times: 1 },
    ]);
    expect(w.rows("SELECT rows FROM kept")).toEqual([{ rows: 2 }]);
    const [failure] = await failures(w.env);
    expect(failure).toMatchObject({ id: "0123456789abcdef", times: 6, installs: 2, versions: ["0.1.153", "0.1.154"], stack: ["at run (server/index.ts:10)"] });
  });

  it("keeps only the fields of a report, each within its length, and nothing else that was sent with it", async () => {
    const w = setUp();
    expect((await w.post({ ...report(), conversation: "what the person said", extra: { nested: true } })).status).toBe(201);
    expect(Object.keys(w.rows("SELECT * FROM reports")[0]!).sort()).toEqual(["first_at", "id", "install_id", "last_at", "message", "name", "place", "platform", "stack", "times", "version"]);
    expect(JSON.stringify(w.rows("SELECT * FROM reports"))).not.toContain("what the person said");
    for (const bad of [{ ...report(), id: "not hex" }, { ...report(), message: "x".repeat(401) }, { ...report(), count: 0 }, { ...report(), installId: undefined }, [report()], "text", null]) {
      expect((await w.post(bad)).status, JSON.stringify(bad).slice(0, 60)).toBe(400);
    }
    expect((await w.post("{not json")).status).toBe(400);
    expect(w.rows("SELECT COUNT(*) AS n FROM reports")).toEqual([{ n: 1 }]);
  });

  it("refuses what is too large, by what the sender says and by what actually arrives", async () => {
    const w = setUp();
    const big = JSON.stringify({ ...report(), padding: "x".repeat(40_000) });
    expect((await w.post(big)).status).toBe(413);
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode(big)); controller.close(); } });
    const unsized = await worker.fetch(new Request("https://reports.example/reports", { method: "POST", body: stream, duplex: "half" } as RequestInit), w.env);
    expect(unsized.status).toBe(413);
    expect(w.rows("SELECT COUNT(*) AS n FROM reports")).toEqual([{ n: 0 }]);
  });

  it("limits each sender, by a key that is not their address", async () => {
    let allowed = true;
    const w = setUp({ reportsAllowed: () => allowed });
    expect((await w.post(report(), "198.51.100.4")).status).toBe(201);
    allowed = false;
    expect((await w.post(report({ id: "fedcba9876543210" }), "198.51.100.4")).status).toBe(429);
    expect(w.rows("SELECT COUNT(*) AS n FROM reports")).toEqual([{ n: 1 }]);
    expect(w.limited).toHaveLength(2);
    expect(new Set(w.limited).size).toBe(1);
    expect(w.limited.join()).not.toContain("198.51.100.4");
    await w.post(report(), "198.51.100.5");
    expect(new Set(w.limited).size).toBe(2);
  });

  it("when it is full, refuses failures it has not seen and still counts the ones it has", async () => {
    const w = setUp();
    await w.post(report());
    w.rows(`UPDATE kept SET rows = ${ROWS_MAX} RETURNING rows`);
    expect((await w.post(report({ id: "fedcba9876543210" }))).status).toBe(507);
    expect((await w.post(report({ count: 4, newSince: 1 }))).status).toBe(201);
    expect(w.rows("SELECT id, times FROM reports")).toEqual([{ id: "0123456789abcdef", times: 4 }]);
  });

  it("shows the list to nobody without the password, and never takes it from the address", async () => {
    const w = setUp();
    await w.post(report());
    const none = await w.read(null);
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toContain("Basic");
    expect((await w.read("the wrong password")).status).toBe(401);
    expect((await w.read(PASSWORD.slice(0, -1))).status).toBe(401);
    expect((await w.read(null, `/?key=${encodeURIComponent(PASSWORD)}`)).status).toBe(401);
    expect((await w.ask("/", { headers: { authorization: `Bearer ${PASSWORD}` } })).status).toBe(401);
    for (const refused of [none, await w.read("the wrong password")]) expect(await refused.text()).not.toContain("TypeError");
    const shut = setUp({ password: null });
    expect((await shut.read("")).status).toBe(503);
    expect((await shut.read(PASSWORD)).status).toBe(503);
  });

  it("counts every try at the password, so a guesser is slowed whatever they send", async () => {
    let allowed = true;
    const w = setUp({ readsAllowed: () => allowed });
    expect((await w.read()).status).toBe(200);
    allowed = false;
    expect((await w.read("guess")).status).toBe(429);
    expect((await w.read()).status).toBe(429);
    expect(w.limited.filter((entry) => entry.startsWith("reader:"))).toHaveLength(3);
    expect((await w.read(null)).status).toBe(401);
    expect(w.limited.filter((entry) => entry.startsWith("reader:"))).toHaveLength(3);
  });

  it("lists failures with the one on the most installs first, in the words of its latest report, and as text only", async () => {
    const w = setUp();
    await w.post(report({ id: "1111111111111111", name: "RangeError", message: "<script>alert(1)</script>", count: 50, newSince: 50 }));
    await w.post(report({ id: "2222222222222222", name: "TypeError", message: "an older wording" }));
    await w.post(report({ id: "2222222222222222", name: "TypeError", message: "the newest wording", installId: "bbbbbbbbbbbbbbbb", count: 1, newSince: 1 }));
    w.rows("UPDATE reports SET last_at = last_at + 60000 WHERE install_id = ? RETURNING id", "bbbbbbbbbbbbbbbb");
    const shown = await w.read();
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-type")).toContain("text/html");
    expect(shown.headers.get("cache-control")).toBe("no-store");
    expect(shown.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(shown.headers.get("x-content-type-options")).toBe("nosniff");
    const html = await shown.text();
    expect(html).toContain("2 different failures");
    expect(html.indexOf("TypeError")).toBeLessThan(html.indexOf("RangeError"));
    expect(html).toContain("the newest wording");
    expect(html).not.toContain("an older wording");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("forgets what has not been seen again for half a year, and counts what is left", async () => {
    const w = setUp();
    await w.post(report());
    await w.post(report({ id: "fedcba9876543210" }));
    const now = Date.now();
    w.rows("UPDATE reports SET last_at = ? WHERE id = ? RETURNING id", now - (KEEP_DAYS + 1) * DAY, "fedcba9876543210");
    w.rows("UPDATE kept SET rows = 99 RETURNING rows");
    await tidy(w.env, now);
    expect(w.rows("SELECT id FROM reports")).toEqual([{ id: "0123456789abcdef" }]);
    expect(w.rows("SELECT rows FROM kept")).toEqual([{ rows: 1 }]);
    await worker.scheduled({} as ScheduledController, w.env);
    expect(w.rows("SELECT rows FROM kept")).toEqual([{ rows: 1 }]);
  });

  it("answers nothing else, and says nothing of why when it fails itself", async () => {
    const w = setUp();
    for (const [method, path] of [["GET", "/reports"], ["POST", "/"], ["DELETE", "/reports"], ["GET", "/admin"], ["PUT", "/reports"]] as const) {
      expect((await w.ask(path, { method })).status, `${method} ${path}`).toBe(404);
    }
    const broken = { ...w.env, DB: { prepare: () => { throw new Error("D1_ERROR: secret table detail"); } } } as unknown as Env;
    const failed = await worker.fetch(new Request("https://reports.example/reports", { method: "POST", body: JSON.stringify(report()) }), broken);
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("secret table detail");
  });
});

describe("reports people send with @devs", () => {
  const bug = (more: Record<string, unknown> = {}) => ({
    installId: "env-1234", source: "bot", description: "@devs a teammate's file never arrived", appVersion: "0.1.153", platform: "linux",
    diagnostics: "Bot: Explorer\nEngine: claude", ...more,
  });
  const send = (w: ReturnType<typeof setUp>, body: unknown, path = "/api/bug-reports") =>
    w.ask(path, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json" } });

  it("keeps a report in the person's own words, answers with its id, and shows it to the reader above the failures", async () => {
    const w = setUp();
    const answer = await send(w, bug({ contactEmail: "ada@example.com", conversation: "must not be kept" }));
    expect(answer.status).toBe(201);
    const { id } = await answer.json() as { id: string };
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(w.rows("SELECT id, install_id, app_version, platform, description, contact, status, fixed_in FROM bug_reports")).toEqual([
      { id, install_id: "env-1234", app_version: "0.1.153", platform: "linux", description: "@devs a teammate's file never arrived", contact: "ada@example.com", status: "received", fixed_in: null },
    ]);
    expect(JSON.stringify(w.rows("SELECT * FROM bug_reports"))).not.toContain("must not be kept");
    const [shown] = await bugReports(w.env);
    expect(shown).toMatchObject({ id, description: "@devs a teammate's file never arrived", status: "received" });
    const listed = await (await w.read()).text();
    expect(listed).toContain("a teammate&#39;s file never arrived");
    expect(listed.indexOf("Reports people sent")).toBeLessThan(listed.indexOf("Failures the app saw"));
    expect((await w.read(null)).status, "the list stays behind the password").toBe(401);
  });

  it("refuses what is not a report, a report with nothing said, one too long, and a sender past the limit", async () => {
    const w = setUp();
    expect((await send(w, "not json")).status).toBe(400);
    expect((await send(w, bug({ source: "page" }))).status).toBe(400);
    expect((await send(w, bug({ description: "   " }))).status).toBe(400);
    expect((await send(w, bug({ description: "x".repeat(10_001) }))).status).toBe(400);
    expect((await send(w, bug({ diagnostics: "x".repeat(601 * 1024) }))).status).toBe(413);
    expect(w.rows("SELECT COUNT(*) AS n FROM bug_reports")).toEqual([{ n: 0 }]);
    const limited = setUp({ reportsAllowed: () => false });
    const refused = await send(limited, bug());
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ retryAfter: 60 });
  });

  it("tells an app what became of its own reports, and nothing of another app's", async () => {
    const w = setUp();
    const { id } = await (await send(w, bug())).json() as { id: string };
    const { id: fixed } = await (await send(w, bug({ description: "the second" }))).json() as { id: string };
    const { id: theirs } = await (await send(w, bug({ installId: "env-other" }))).json() as { id: string };
    await w.env.DB.prepare("UPDATE bug_reports SET status = 'fixed', fixed_in = '0.1.160' WHERE id = ?").bind(fixed).run();
    const asked = await send(w, { installId: "env-1234", ids: [id, fixed, theirs, "never-sent"] }, "/api/bug-reports/status");
    expect(asked.status).toBe(200);
    expect(await asked.json()).toEqual({
      reports: [
        { id, status: "received", fixedIn: null },
        { id: fixed, status: "fixed", fixedIn: "0.1.160" },
        { id: theirs, status: "unknown", fixedIn: null },
        { id: "never-sent", status: "unknown", fixedIn: null },
      ],
      notify: true,
    });
    expect((await send(w, { installId: "env-1234", ids: ["has a space"] }, "/api/bug-reports/status")).status).toBe(400);
    expect((await send(w, { installId: "env-1234", ids: [] }, "/api/bug-reports/status")).status).toBe(200);
  });

  it("forgets a person's report with the failures, after the same number of days", async () => {
    const w = setUp();
    await send(w, bug());
    await tidy(w.env, Date.now() + (KEEP_DAYS + 1) * DAY);
    expect(w.rows("SELECT COUNT(*) AS n FROM bug_reports")).toEqual([{ n: 0 }]);
  });
});
