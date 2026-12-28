// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { CLIENT_REPORT_WINDOW_MS, CLIENT_REPORTS_PER_WINDOW, clientReport, sendErrorReportsRegularly, createErrorReportRoutes, createErrorReports, ERROR_REPORT_URL, errorReportReceiver, ERROR_REPORTS_KEPT, ERROR_REPORTS_SENT_PER_DAY, errorId, errorShape, failureCode, installIdOf, ownToolFailure, scrubErrorText, sentFrame, watchProcessFailures, type ErrorReportsOptions } from "./error-reports.ts";

const HOME = "/Users/ada", USER = "ada", SECRET = "sk-live-9f3k2j5h8d7s6a1q";
function world(extra: Partial<ErrorReportsOptions> = {}, startedAgoMs = 86_400_000) {
  let time = Date.UTC(2026, 10, 13, 9);
  const file = join(mkdtempSync(join(tmpdir(), "perseva-errors-")), "core", "error-reports.json");
  const sent: Array<Record<string, unknown>> = [];
  const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); return new Response("{}", { status: 200 }); });
  const make = () => createErrorReports({ file, version: "0.1.153", platform: "darwin", installId: () => "install-1", now: () => time, home: HOME, user: USER,
    redact: (text) => text.replaceAll(SECRET, "•••"), fetch: fetcher as unknown as typeof fetch, receiver: () => "https://errors.example.test/reports", ...extra });
  const reports = make();
  // A day has passed since the first start, so reports go out; "waits for the owner" below covers the day itself.
  time += startedAgoMs;
  return { file, sent, fetcher, make, reports, tick: (ms: number) => { time += ms; } };
}
function boom(message: string, frames = ["at runTurn (/Users/ada/app/server/core-host/host.ts:120:9)", "at step (/Users/ada/app/core/goals/loop.ts:44:3)"]): Error {
  const error = new TypeError(message);
  error.stack = `TypeError: ${message}\n    ${frames.join("\n    ")}`;
  return error;
}

describe("what a report may hold", () => {
  it("has nothing in it that says whose computer this is", () => {
    const who = { home: HOME, user: USER, redact: (text: string) => text.replaceAll(SECRET, "•••") };
    const said = scrubErrorText(`ENOENT: /Users/ada/Documents/plan.md for ada with ${SECRET} at https://ada:hunter2@db.example/x mail ada@example.com token ${"a".repeat(40)}`, who);
    for (const leak of ["/Users/ada", "ada@", SECRET, "hunter2", "a".repeat(40)]) expect(said).not.toContain(leak);
    expect(said).toContain("~/Documents/plan.md");
    expect(scrubErrorText("/home/grace/x and C:\\Users\\Grace\\y", who)).toBe("/home/~/x and C:\\Users\\~\\y");
  });

  it("keeps a failure's name, a short message and the top of its stack, scrubbed, and nothing of a conversation", () => {
    const w = world();
    const kept = w.reports.note(boom(`cannot read ${HOME}/notes with ${SECRET} ${"x".repeat(900)}`), "turn")!;
    expect(kept).toMatchObject({ place: "turn", name: "TypeError", count: 1, version: "0.1.153", platform: "darwin", sent: 0 });
    expect(kept.message.length).toBeLessThanOrEqual(400);
    expect(JSON.stringify(kept)).not.toContain(HOME);
    expect(JSON.stringify(kept)).not.toContain(SECRET);
    expect(kept.stack[0]).toBe("at runTurn (~/app/server/core-host/host.ts:120:9)");
    expect(Object.keys(kept).sort()).toEqual(["count", "firstAt", "id", "lastAt", "message", "name", "place", "platform", "sent", "stack", "version"]);
  });

  it("counts the same failure once however often it happens, and tells two failures apart", () => {
    const w = world();
    const first = w.reports.note(boom("item 12 is missing"), "turn")!;
    w.tick(60_000);
    const again = w.reports.note(boom("item 97 is missing"), "turn")!;
    expect(again.id).toBe(first.id);
    expect(again).toMatchObject({ count: 2, message: "item 97 is missing" });
    expect(again.lastAt - again.firstAt).toBe(60_000);
    w.reports.note(boom("item 12 is missing", ["at other (/Users/ada/app/server/store.ts:9:1)"]), "turn");
    w.reports.note(boom("item 12 is missing"), "browser");
    expect(w.reports.recent()).toHaveLength(3);
    expect(errorId("turn", "E", "m", ["at f (/a/b/server/x.ts:10:5)"])).toBe(errorId("turn", "E", "other words", ["at f (/somewhere/else/server/x.ts:10:99)"]));
  });

  it("takes what is not an Error, and ignores what says nothing", () => {
    const w = world();
    expect(w.reports.note("plain words went wrong", "server")).toMatchObject({ name: "Error", message: "plain words went wrong", stack: [] });
    expect(w.reports.note({ code: 7 }, "server")?.message).toBe('{"code":7}');
    expect(w.reports.note("", "server")).toBeNull();
  });

  it("keeps the newest hundred on the person's own disk, readable by them alone, across a restart", () => {
    const w = world();
    for (let n = 0; n < ERROR_REPORTS_KEPT + 20; n++) { w.tick(1000); w.reports.note(boom(`failure`, [`at f${n} (/Users/ada/app/server/f${n}.ts:1:1)`]), "server"); }
    expect(w.reports.recent()).toHaveLength(ERROR_REPORTS_KEPT);
    expect(statSync(w.file).mode & 0o777).toBe(0o600);
    expect(readFileSync(w.file, "utf8")).not.toContain(HOME);
    expect(w.make().recent()).toHaveLength(ERROR_REPORTS_KEPT);
  });

  it("drops from the person's own list anything that is not a report, when the file has been edited", () => {
    const w = world();
    w.reports.note(boom("real"), "server");
    const good = JSON.parse(readFileSync(w.file, "utf8")).reports[0];
    writeFileSync(w.file, JSON.stringify({ chose: true, send: "yes", sentOn: { day: "today" }, reports: [good, { ...good, id: "b", count: "many" }, { ...good, id: "c", stack: [7] }, { ...good, id: "d", message: null }, { id: "e" }, null, "x"] }));
    const again = w.make();
    expect(again.recent().map((one) => one.id)).toEqual([good.id]);
    // Once the owner has chosen, only the word true means on.
    expect(again.sending()).toBe(false);
  });

  it("tells failed turns apart by what failed and the shape of what was said, not by where they were counted", () => {
    const w = world();
    const first = w.reports.note({ name: "A turn failed: engine", message: "The engine stopped: exit code 137 after 41 s" }, "turn");
    const same = w.reports.note({ name: "A turn failed: engine", message: "The engine stopped: exit code 137 after 9 s" }, "turn");
    const other = w.reports.note({ name: "A turn failed: engine", message: "The engine could not be started" }, "turn");
    const otherKind = w.reports.note({ name: "A turn failed: tool", message: "The engine stopped: exit code 137 after 41 s" }, "turn");
    expect(first).toMatchObject({ name: "A turn failed: engine", stack: [], count: 2 });
    expect(same?.id).toBe(first?.id);
    expect(new Set([first?.id, other?.id, otherKind?.id]).size).toBe(3);
    expect(w.reports.recent()).toHaveLength(3);
  });
});

describe("what leaves the computer", () => {
  it("is the shape of what was said: no address, nothing quoted, no path, no file, no number", () => {
    expect(errorShape("Navigation to https://intranet.acme.example/q3-plan?token=abc failed: 404")).toBe("Navigation to <address> failed: #");
    expect(errorShape(`No option matches "Ada Lovelace" in 'the size list' or \`x\``)).toBe("No option matches <text> in <text> or <text>");
    expect(errorShape("cannot open ~/Documents/Acme merger/plan.md")).toBe("cannot open <path>");
    expect(errorShape("cannot open ~/My Client Files 2026/Acme Corp/plan.md: permission denied (code 13)")).toBe("cannot open <path>: permission denied (code #)");
    expect(errorShape("read 5 / 3 of input and/or output")).toBe("read # / # of input and/or output");
    expect(errorShape("ENOENT: no such file or directory, open /srv/clients/acme/ledger.xlsx")).toBe("ENOENT: no such file or directory, open <path>");
    expect(errorShape("could not read C:\\Users\\~\\Desktop\\offer.docx")).toBe("could not read <path>");
    expect(errorShape("could not parse q3-forecast.xlsx: row 12")).toBe("could not parse <file>: row #");
    expect(errorShape("could not parse Acme Offer 2026.pdf")).toBe("could not parse <file>");
    // An apostrophe in a word is not a quotation, and what a failure is called survives.
    expect(errorShape("The engine isn't running and can't be reached")).toBe("The engine isn't running and can't be reached");
    expect(errorShape("x.y is not a function")).toBe("x.y is not a function");
    expect(errorShape("Cannot read properties of undefined (reading 'threadId')")).toBe("Cannot read properties of undefined (reading <text>)");
    expect(errorShape("a".repeat(500))).toHaveLength(200);
  });

  it("is where in the app's own code, or that it was outside it", () => {
    expect(sentFrame("at runTurn (~/work/Acme/checkout/server/core-host/host.ts:120:9)")).toBe("at runTurn server/core-host/host.ts:120");
    expect(sentFrame("at step (file:///Applications/Perseva.app/Contents/Resources/app/core/goals/loop.ts:44:3)")).toBe("at step core/goals/loop.ts:44");
    expect(sentFrame("at plugin (~/Acme tools/secret-plugin/index.js:3:1)")).toBe("at plugin (outside the app)");
    expect(sentFrame("at /opt/acme/secret-plugin/index.js:3:1")).toBe("at (outside the app)");
    expect(sentFrame("at Module._compile (node:internal/modules/cjs/loader:1554:14)")).toBe("at Module._compile (node:internal/modules/cjs/loader:1554:14)");
    expect(sentFrame("at plugin (/opt/acme/secret-plugin/index.js:3:1)")).toBe("at plugin (outside the app)");
    expect(sentFrame("at node:internal/process/task_queues:105:5")).toBe("at node:internal/process/task_queues:105:5");
  });

  it("is where in a page's bundled code, by the column, with nothing of the address it was served from", () => {
    expect(sentFrame("at render (https://bots.example.com/assets/index-abc123.js:1:2345)")).toBe("at render assets/index-abc123.js:1:2345");
    expect(sentFrame("at https://82-25-110-14.sslip.io/assets/App-9f2c.js:1:77")).toBe("at assets/App-9f2c.js:1:77");
    expect(sentFrame("at inject (https://tracker.example.net/lib/widget.js:1:9)")).toBe("at inject (outside the app)");
    expect(errorId("browser", "TypeError", "x", ["at render (https://a.example/assets/index-abc123.js:1:2345)"]))
      .toBe(errorId("browser", "TypeError", "y", ["at render (https://b.example/assets/index-abc123.js:1:2345)"]));
  });

  it("sends the shape and the place, and keeps the words for the person's own list", async () => {
    const w = world();
    w.reports.setSending(true);
    w.reports.note(boom(`could not save "Acme offer" to /Users/ada/Clients/Acme/offer.pdf (attempt 3)`, ["at save (/Users/ada/Clients/Acme/app/server/files.ts:10:2)", "at hook (/Users/ada/Clients/Acme/hooks/after.js:1:1)"]), "server");
    expect(await w.reports.flush()).toBe(1);
    const sent = JSON.stringify(w.sent[0]);
    for (const leak of ["Acme", "offer", "ada", "Clients", "attempt 3"]) expect(sent).not.toContain(leak);
    expect(w.sent[0]).toMatchObject({ name: "TypeError", message: "could not save <text> to <path> (attempt #)", stack: ["at save server/files.ts:10", "at hook (outside the app)"] });
    expect(w.reports.recent()[0]!.message).toBe(`could not save "Acme offer" to ~/Clients/Acme/offer.pdf (attempt 3)`);
  });
});

describe("two sends at once", () => {
  it("send a failure once, and count one that happens meanwhile for the next send", async () => {
    const sent: Array<{ newSince: number }> = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    const w = world({ fetch: (async (_url: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); await held; return new Response("{}", { status: 200 }); }) as unknown as typeof fetch });
    w.reports.setSending(true);
    w.reports.note(boom("a"), "turn");
    const first = w.reports.flush();
    await Promise.resolve();
    expect(await w.reports.flush()).toBe(0);
    w.reports.note(boom("a"), "turn");
    release();
    expect(await first).toBe(1);
    expect(sent).toHaveLength(1);
    expect(await w.reports.flush()).toBe(1);
    expect(sent.map((one) => one.newSince)).toEqual([1, 1]);
  });
});

describe("sending reports on", () => {
  it("waits for the owner to read the notice and choose, or for a day with nobody there to read it", async () => {
    const w = world({}, 0);
    w.reports.note(boom("item 12 is missing"), "turn");
    expect(await w.reports.flush()).toBe(0);
    w.tick(23 * 3_600_000);
    // The wait is from the first start, not from the latest one.
    expect(await w.make().flush()).toBe(0);
    w.tick(3_600_000);
    expect(await w.make().flush()).toBe(1);

    const chosen = world({}, 0);
    chosen.reports.note(boom("item 12 is missing"), "turn");
    chosen.reports.setSending(true);
    expect(await chosen.reports.flush()).toBe(1);
    expect(JSON.parse(readFileSync(chosen.file, "utf8"))).not.toHaveProperty("since");
  });

  it("sends of a failed own tool only its name and an error code: its answer names the person's bots and servers", async () => {
    const w = world();
    const line = (output: string) => ownToolFailure({ kind: "activity", tool: { name: "mcp__agents__coordinate_bots", ok: false, output } })!;
    const kept = w.reports.note(line("No bot named Priya Sharma in Acme Payroll"), "bot")!;
    w.reports.note(line("could not reach intranet.acme-corp.com: ECONNREFUSED"), "bot");
    w.reports.note(line("The broker answered HTTP 502 for Acme"), "bot");
    expect(await w.reports.flush()).toBe(3);
    expect(w.sent.map((body) => [body.name, body.message])).toEqual([
      ["A bot's tool failed: coordinate_bots", "HTTP 502"], ["A bot's tool failed: coordinate_bots", "ECONNREFUSED"], ["A bot's tool failed: coordinate_bots", "no code"]]);
    expect(JSON.stringify(w.sent)).not.toMatch(/Priya|Acme|acme-corp/);
    // What is sent is told apart by tool and code; the list on the person's own disk keeps the answer for them to read.
    expect(w.sent[2]!.id).toBe(errorId("bot", kept.name, "no code", []));
    expect(w.sent[2]!.id).not.toBe(kept.id);
    expect(w.reports.recent().map((one) => one.message)).toContain("No bot named Priya Sharma in Acme Payroll");
    expect(failureCode("ERIC at EMEA said status 12 and Error 7")).toBe("no code");
  });

  it("is on until the owner switches it off, and keeps what they chose", async () => {
    const w = world();
    expect(w.reports.sending()).toBe(true);
    w.reports.note(boom("a"), "turn");
    expect(await w.reports.flush()).toBe(1);
    w.reports.setSending(false);
    w.reports.note(boom("b", ["at other (/Users/ada/app/server/other.ts:3:1)"]), "turn");
    expect(await w.reports.flush()).toBe(0);
    expect(w.fetcher).toHaveBeenCalledTimes(1);
    expect(w.make().sending()).toBe(false);
    w.reports.forget();
    expect(w.make().sending()).toBe(false);
    // A list written when off was what every install started as holds no choice of the owner's.
    writeFileSync(w.file, JSON.stringify({ send: false, reports: [] }));
    expect(w.make().sending()).toBe(true);
    // A list that cannot be read cannot say what they chose: then nothing is sent.
    writeFileSync(w.file, "{not json");
    expect(w.make().sending()).toBe(false);
  });

  it("has somewhere to send to only as a built app, or where one is named; off stops it whatever is named", async () => {
    expect(ERROR_REPORT_URL).toBe("https://perseva-error-reports.rutvij.workers.dev/reports");
    expect(errorReportReceiver({}, true)).toBe(ERROR_REPORT_URL);
    expect(errorReportReceiver({}, false)).toBe("");
    expect(errorReportReceiver({ PSV_ERROR_REPORT_URL: " http://127.0.0.1:4400/reports " }, false)).toBe("http://127.0.0.1:4400/reports");
    expect(errorReportReceiver({ PSV_ERROR_REPORT_URL: "https://other.example/reports" }, true)).toBe("https://other.example/reports");
    expect(errorReportReceiver({ PSV_ERROR_REPORT_URL: "" }, true)).toBe("");
    for (const off of ["off", "0", "false", "No", " OFF "]) expect(errorReportReceiver({ PSV_ERROR_REPORTS: off, PSV_ERROR_REPORT_URL: "https://other.example/reports" }, true), off).toBe("");
    expect(errorReportReceiver({ PSV_ERROR_REPORTS: "on" }, true)).toBe(ERROR_REPORT_URL);
    // This test is itself a run from source: the tests of this app report to nobody.
    expect(errorReportReceiver({})).toBe("");

    for (const none of [world({ receiver: () => "" }), world({ receiver: undefined })]) {
      none.reports.note(boom("a"), "turn");
      expect(none.reports.sending()).toBe(true);
      expect(none.reports.hasReceiver()).toBe(false);
      expect(await none.reports.flush()).toBe(0);
      expect(none.fetcher).not.toHaveBeenCalled();
    }
  });

  it("once on, tells the receiver each failure once, then only that it happened again", async () => {
    const w = world();
    w.reports.setSending(true);
    w.reports.note(boom("a"), "turn");
    w.reports.note(boom("a"), "turn");
    expect(await w.reports.flush()).toBe(1);
    expect(w.sent[0]).toMatchObject({ installId: "install-1", name: "TypeError", count: 2, newSince: 2, version: "0.1.153" });
    expect(w.sent[0]).not.toHaveProperty("sent");
    expect(await w.reports.flush()).toBe(0);
    w.reports.note(boom("a"), "turn");
    expect(await w.reports.flush()).toBe(1);
    expect(w.sent[1]).toMatchObject({ count: 3, newSince: 1 });
    expect(w.make().sending()).toBe(true);
  });

  it("sends at most twenty a day, only to an https address or this computer, and survives a receiver that is down", async () => {
    const w = world();
    w.reports.setSending(true);
    for (let n = 0; n < ERROR_REPORTS_SENT_PER_DAY + 5; n++) w.reports.note(boom("x", [`at g${n} (/Users/ada/app/server/g${n}.ts:1:1)`]), "server");
    expect(await w.reports.flush()).toBe(ERROR_REPORTS_SENT_PER_DAY);
    expect(await w.reports.flush()).toBe(0);
    w.tick(86_400_000);
    expect(await w.reports.flush()).toBe(5);

    const plain = world({ receiver: () => "http://errors.example.test/reports" });
    plain.reports.setSending(true); plain.reports.note(boom("a"), "turn");
    expect(plain.reports.hasReceiver()).toBe(false);
    expect(await plain.reports.flush()).toBe(0);
    expect(world({ receiver: () => "http://127.0.0.1:4400/reports" }).reports.hasReceiver()).toBe(true);

    const down = world({ fetch: (async () => { throw new Error("offline"); }) as unknown as typeof fetch });
    down.reports.setSending(true); down.reports.note(boom("a"), "turn");
    await expect(down.reports.flush()).resolves.toBe(0);
    expect(down.reports.recent()[0]!.sent).toBe(0);
  });

  it("forgets the list when the person clears it, and keeps their choice", () => {
    const w = world();
    w.reports.setSending(true);
    w.reports.note(boom("a"), "turn");
    w.reports.forget();
    expect(w.reports.recent()).toEqual([]);
    expect(w.make().sending()).toBe(true);
  });
});

describe("around the list", () => {
  it("names an install without saying which it is", () => {
    const dir = mkdtempSync(join(tmpdir(), "perseva-install-"));
    expect(installIdOf(dir)).toBe("unknown");
    writeFileSync(join(dir, "environment-id"), "4b7c1f2e-0a9d-4c2b-9f1e-6d5a4b3c2d1e\n");
    const id = installIdOf(dir);
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(id).not.toContain("4b7c1f2e");
    expect(installIdOf(dir)).toBe(id);
    // A bug report can carry an email address: its name for the install cannot be matched to the error reports'.
    expect(installIdOf(dir, "perseva-bug-reports")).toMatch(/^[0-9a-f]{16}$/);
    expect(installIdOf(dir, "perseva-bug-reports")).not.toBe(id);
  });

  it("counts what ends the server process, through the newest list, with one listener however often it is asked", () => {
    const on = vi.fn();
    const first = world(), second = world();
    watchProcessFailures(first.reports, { on } as never);
    watchProcessFailures(second.reports, { on } as never);
    expect(on.mock.calls.filter(([name]) => name === "uncaughtExceptionMonitor").length).toBeLessThanOrEqual(1);
    const listener = on.mock.calls.find(([name]) => name === "uncaughtExceptionMonitor")?.[1] as ((error: unknown) => void) | undefined;
    listener?.(new Error("the server fell over"));
    if (listener) expect(second.reports.recent()[0]).toMatchObject({ place: "server", message: "the server fell over" });
  });

  it("is the owner's alone to read, clear and switch", async () => {
    const w = world();
    w.reports.note(new Error("x"), "turn");
    const route = createErrorReportRoutes({ owner: (auth) => (auth as { owner?: boolean }).owner === true, refusal: "Only the owner.", reports: w.reports });
    const call = async (method: string, owner: boolean, body?: unknown) => {
      let answer: { status: number; body: Record<string, unknown> } | null = null;
      const passed = await route({ req: {}, res: {}, path: "/api/harness/errors", method, auth: { owner }, json: (_res: unknown, status: number, sent: Record<string, unknown>) => { answer = { status, body: sent }; }, readBody: async () => body } as never);
      return answer ?? passed;
    };
    expect(await call("GET", false)).toMatchObject({ status: 403 });
    expect(await call("GET", true)).toMatchObject({ status: 200, body: { sending: true, chose: false, hasReceiver: true } });
    expect(((await call("GET", true)) as unknown as { body: { reports: unknown[] } }).body.reports).toHaveLength(1);
    expect(await call("PATCH", true, { sending: "yes" })).toMatchObject({ status: 400 });
    expect(await call("PATCH", true, { sending: true, extra: 1 })).toMatchObject({ status: 400 });
    expect(await call("PATCH", true, { sending: false })).toMatchObject({ status: 200, body: { sending: false, chose: true } });
    expect(await call("PATCH", true, { sending: true })).toMatchObject({ status: 200, body: { sending: true, chose: true } });
    expect(await call("PATCH", false, { sending: false })).toMatchObject({ status: 403 });
    expect(await call("DELETE", true)).toMatchObject({ status: 200, body: { reports: [] } });
  });
});

describe("what a page or the desktop shell may add", () => {
  const routeFor = (w: ReturnType<typeof world>, now = () => 0) => {
    let noted = 0;
    const route = createErrorReportRoutes({ owner: () => false, refusal: "Only the owner.", reports: w.reports, noted: () => { noted++; }, now });
    const post = async (body: unknown) => {
      let answer: { status: number; body: Record<string, unknown> } | null = null;
      await route({ req: {}, res: {}, path: "/api/harness/errors", method: "POST", auth: {}, json: (_res: unknown, status: number, sent: Record<string, unknown>) => { answer = { status, body: sent }; }, readBody: async () => body } as never);
      return answer as unknown as { status: number; body: Record<string, unknown> };
    };
    return { post, noted: () => noted };
  };

  it("is a failure of its own page or shell, kept scrubbed beside the server's, by any signed-in device", async () => {
    const w = world();
    const { post, noted } = routeFor(w);
    expect(await post({ place: "browser", name: "TypeError", message: `x is not a function in ${HOME}/notes with ${SECRET}`, stack: ["at render (https://bots.example.com/assets/index-abc123.js:1:2345)", "not a frame"] }))
      .toMatchObject({ status: 202 });
    expect(await post({ place: "desktop", name: "render-process-gone", message: "surface=main-window reason=crashed exitCode=11" })).toMatchObject({ status: 202 });
    const kept = w.reports.recent();
    expect(kept.map((one) => one.place).sort()).toEqual(["browser", "desktop"]);
    const page = kept.find((one) => one.place === "browser")!;
    expect(page).toMatchObject({ name: "TypeError", stack: ["at render (https://bots.example.com/assets/index-abc123.js:1:2345)"] });
    expect(page.message).not.toContain(HOME);
    expect(page.message).not.toContain(SECRET);
    expect(noted()).toBe(2);
  });

  it("is refused when it is not a report, or claims to be the server's or a turn's", async () => {
    const { post } = routeFor(world());
    for (const body of [null, "text", [], {}, { place: "server", message: "x" }, { place: "turn", message: "x" }, { place: "browser" }, { place: "browser", message: 7 },
      { place: "browser", message: "   " }, { place: "browser", message: "x", stack: "at a (b:1:1)" }, { place: "browser", message: "x", stack: [1] }, { place: "browser", message: "x", name: 5 }]) {
      expect(await post(body), JSON.stringify(body)).toMatchObject({ status: 400 });
    }
  });

  it("is cut to size: a long message, a long stack and long lines", () => {
    const report = clientReport({ place: "browser", name: "N".repeat(300), message: "m".repeat(9_000), stack: Array.from({ length: 80 }, (_, at) => `at f${at} (${"p".repeat(900)})`) })!;
    expect(report.error.name).toHaveLength(80);
    expect(report.error.message).toHaveLength(2_000);
    const frames = report.error.stack!.split("\n").slice(1);
    expect(frames).toHaveLength(30);
    expect(Math.max(...frames.map((line) => line.trim().length))).toBeLessThanOrEqual(400);
  });

  it("is limited in number, and the limit lifts when its window has passed", async () => {
    const w = world();
    let time = 1_000;
    const { post } = routeFor(w, () => time);
    for (let index = 0; index < CLIENT_REPORTS_PER_WINDOW; index++) expect((await post({ place: "browser", message: `failure ${index}` })).status).toBe(202);
    expect(await post({ place: "browser", message: "one too many" })).toMatchObject({ status: 429 });
    time += CLIENT_REPORT_WINDOW_MS;
    expect(await post({ place: "browser", message: "after the window" })).toMatchObject({ status: 202 });
  });
});

describe("sending what is waiting", () => {
  it("happens soon after the server starts and then now and again, until stopped", () => {
    vi.useFakeTimers();
    try {
      const flush = vi.fn(async () => 0);
      const stop = sendErrorReportsRegularly({ flush }, { first: 1_000, every: 10_000 });
      vi.advanceTimersByTime(999);
      expect(flush).toHaveBeenCalledTimes(0);
      vi.advanceTimersByTime(1);
      expect(flush).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(20_000);
      expect(flush).toHaveBeenCalledTimes(3);
      stop();
      vi.advanceTimersByTime(60_000);
      expect(flush).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
