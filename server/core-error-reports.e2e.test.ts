// Copyright (c) 2026 the Perseva authors.
import { randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const SAID = "Compare the Halvorsen invoice with ledger-2031.xlsx";
const ENGINE_SAID = "This request is not valid for /Users/quillon/secret-plan.txt";

/** A receiver on this machine that keeps what it is sent. */
async function receiver(): Promise<{ url: string; got: Array<{ path: string; body: string }>; server: Server }> {
  const got: Array<{ path: string; body: string }> = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => { got.push({ path: req.url ?? "", body: Buffer.concat(chunks).toString("utf8") }); res.writeHead(201, { "content-type": "application/json" }).end("{}"); });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/reports`, got, server };
}

it("a turn that fails is counted, sent once to the receiver with nothing of the conversation in it, and not sent once the owner switches reports off", async () => {
  const inbox = await receiver();
  const owner = randomBytes(32).toString("base64url");
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => realFetch(input, { ...init,
    headers: { ...Object.fromEntries(new Headers(init.headers)), "x-perseva-desktop-owner": owner } });
  const fixture = await launchVerificationServer({ ...process.env, OMB_TEST_DESKTOP_OWNER_TOKEN: owner, OMB_ERROR_REPORT_URL: inbox.url,
    FAKE_CLAUDE_MODE: "api-error", FAKE_CLAUDE_API_ERROR: ENGINE_SAID });
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json", origin: fixture.info.url },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const errors = async () => (await api("GET", "/api/harness/errors")).body;
    expect(await errors()).toEqual({ sending: true, chose: false, hasReceiver: true, reports: [] });

    const bot = ((await runControlOmb(["new-bot", "--name", "Scout", "--url", fixture.info.url])) as { bot: { id: string; activeTaskId: string } }).bot;
    const threadId = bot.activeTaskId;
    const counted = async (): Promise<number> => (await errors()).reports.reduce((sum: number, one: { count: number }) => sum + one.count, 0);
    const busy = async () => (await api("GET", "/api/bots?messages=0")).body.bots.find((entry: { id: string }) => entry.id === bot.id)?.busy === true;
    /** One message whose turn fails. The app may try such a turn once more by itself, so it is one failure or two. */
    const failTurn = async (): Promise<number> => {
      const before = await counted();
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: SAID, threadId })).status).toBe(202);
      await expect.poll(counted, { timeout: hostTimeout(30_000) }).toBeGreaterThan(before);
      let last = -1;
      await expect.poll(async () => { const now = await counted(), settled = !(await busy()) && now === last; last = now; return settled; }, { timeout: hostTimeout(30_000), interval: 1_000 }).toBe(true);
      return last;
    };
    const first = await failTurn();
    const [kept] = (await errors()).reports;
    expect(kept).toMatchObject({ place: "turn", count: first, sent: 0 });
    expect(inbox.got, "nothing is sent the moment it happens").toEqual([]);

    // Being told and keeping them on sends what has not been sent.
    expect((await api("PATCH", "/api/harness/errors", { sending: true })).body).toMatchObject({ sending: true, chose: true });
    await expect.poll(() => inbox.got.length, { timeout: hostTimeout(15_000) }).toBe(1);
    expect(inbox.got[0]!.path).toBe("/reports");
    const sent = JSON.parse(inbox.got[0]!.body);
    expect(sent).toMatchObject({ id: kept.id, place: "turn", count: first, newSince: first });
    expect(typeof sent.installId).toBe("string");
    for (const secret of [SAID, "Halvorsen", "ledger-2031", "quillon", "secret-plan", fixture.info.dataDir, threadId, bot.id, "Scout", owner]) {
      expect(inbox.got[0]!.body, `the report holds ${secret}`).not.toContain(secret);
    }
    await expect.poll(async () => (await errors()).reports[0]?.sent, { timeout: hostTimeout(10_000) }).toBe(first);

    // The same failure again is one more of the same, and with reports off it goes nowhere.
    expect((await api("PATCH", "/api/harness/errors", { sending: false })).body).toMatchObject({ sending: false, chose: true });
    const second = await failTurn();
    expect((await errors()).reports).toHaveLength(1);
    expect((await api("PATCH", "/api/harness/errors", { sending: false })).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(inbox.got).toHaveLength(1);

    // Switched on again, only that it happened once more is sent.
    expect((await api("PATCH", "/api/harness/errors", { sending: true })).status).toBe(200);
    await expect.poll(() => inbox.got.length, { timeout: hostTimeout(15_000) }).toBe(2);
    expect(JSON.parse(inbox.got[1]!.body)).toMatchObject({ id: kept.id, count: second, newSince: second - first });
  } finally {
    globalThis.fetch = realFetch;
    await fixture.close();
    await new Promise((resolve) => inbox.server.close(resolve));
  }
}, hostTimeout(180_000));

it("a failure the page or the desktop shell saw is kept beside the server's and sent on in the same scrubbed form", async () => {
  const inbox = await receiver();
  const owner = randomBytes(32).toString("base64url");
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => realFetch(input, { ...init,
    headers: { ...Object.fromEntries(new Headers(init.headers)), "x-perseva-desktop-owner": owner } });
  const fixture = await launchVerificationServer({ ...process.env, OMB_TEST_DESKTOP_OWNER_TOKEN: owner, OMB_ERROR_REPORT_URL: inbox.url });
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json", origin: fixture.info.url },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const page = { place: "browser", name: "TypeError", message: `Cannot read "Halvorsen invoice" of undefined in ${fixture.info.dataDir}/notes.md`,
      stack: [`at render (${fixture.info.url}/assets/index-abc123.js:1:2345)`, "at commit (https://tracker.example.net/lib/widget.js:1:9)"] };
    expect(await api("POST", "/api/harness/errors", page)).toMatchObject({ status: 202 });
    expect(await api("POST", "/api/harness/errors", { place: "desktop", name: "render-process-gone", message: "surface=main-window reason=crashed exitCode=11" })).toMatchObject({ status: 202 });
    expect(await api("POST", "/api/harness/errors", { place: "server", message: "not the page's to say" })).toMatchObject({ status: 400 });

    const kept = (await api("GET", "/api/harness/errors")).body.reports as Array<{ place: string; name: string; sent: number }>;
    expect(kept.map((one) => one.place).sort()).toEqual(["browser", "desktop"]);

    expect((await api("PATCH", "/api/harness/errors", { sending: true })).status).toBe(200);
    await expect.poll(() => inbox.got.length, { timeout: hostTimeout(15_000) }).toBe(2);
    const sent = inbox.got.map((one) => JSON.parse(one.body) as { place: string; name: string; message: string; stack: string[] });
    const fromPage = sent.find((one) => one.place === "browser")!;
    expect(fromPage).toMatchObject({ name: "TypeError", stack: ["at render assets/index-abc123.js:1:2345", "at commit (outside the app)"] });
    expect(sent.find((one) => one.place === "desktop")).toMatchObject({ name: "render-process-gone" });
    for (const secret of ["Halvorsen", fixture.info.dataDir, fixture.info.url, "tracker.example.net", owner]) {
      for (const one of inbox.got) expect(one.body, `a report holds ${secret}`).not.toContain(secret);
    }
  } finally {
    globalThis.fetch = realFetch;
    await fixture.close();
    await new Promise((resolve) => inbox.server.close(resolve));
  }
}, hostTimeout(120_000));

