// Copyright (c) 2026 the Perseva authors.
// A long step and a message from the person while it runs: the step is not stopped. The engine holds the message and
// reads it when the step returns, in the same turn.
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const POLL = { name: "Bash", input: { command: "gh run view 42; sleep 30" }, hold: true };
const QUESTION = "Is the PR up yet?";

it("a message to a working core bot does not stop the step; it is read when the step returns", async () => {
  const folder = mkdtempSync(join(tmpdir(), "perseva-core-interrupts-"));
  const calls = join(folder, "calls.json"), release = join(folder, "release"), received = join(folder, "received");
  const owner = randomBytes(32).toString("base64url");
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => realFetch(input, { ...init,
    headers: { ...Object.fromEntries(new Headers(init.headers)), "x-perseva-desktop-owner": owner } });
  const fixture = await launchVerificationServer({ ...process.env, OMB_TEST_DESKTOP_OWNER_TOKEN: owner,
    FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_RELEASE: release, FAKE_CLAUDE_STEER_RECEIVED: received });
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json", origin: fixture.info.url },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const bot = ((await runControlOmb(["new-bot", "--name", "Scout", "--url", fixture.info.url])) as { bot: { id: string; activeTaskId: string } }).bot;
    const threadId = bot.activeTaskId;
    const transcript = async (): Promise<any[]> => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).body.messages;
    const busy = async () => (await api("GET", "/api/bots?messages=0")).body.bots.find((entry: { id: string }) => entry.id === bot.id)?.busy === true;
    const stops = async () => (await transcript()).filter((message) => message.kind === "activity" && String(message.tool?.name ?? "").startsWith("Stopped a step"));
    writeFileSync(calls, JSON.stringify([POLL]));

    expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Open the PR and watch CI", threadId })).status).toBe(202);
    await expect.poll(async () => (await transcript()).some((message) => message.kind === "activity" && JSON.stringify(message.tool ?? {}).includes("gh run view 42")),
      { timeout: hostTimeout(20_000) }).toBe(true);
    rmSync(calls, { force: true });

    const sent = await api("POST", `/api/bots/${bot.id}/messages`, { text: QUESTION, threadId });
    expect(sent.status).toBe(202);
    expect(sent.body.steered).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 5_000));
    expect(await stops(), "three times the setting has passed and the step still runs").toEqual([]);
    expect(await busy()).toBe(true);
    expect(existsSync(received), "the engine holds the message for its next step").toBe(true);
    const replies = async () => (await transcript()).filter((message) => message.role === "bot" && message.kind === "text").length;
    const before = await replies();

    writeFileSync(release, "");
    await expect.poll(replies, { timeout: hostTimeout(30_000) }).toBe(before + 1);
    await expect.poll(busy, { timeout: hostTimeout(15_000) }).toBe(false);
    expect(await stops()).toEqual([]);
    const asked = (await transcript()).filter((message) => message.role === "user" && message.text === QUESTION);
    expect(asked, "the person's message stays one row").toHaveLength(1);
    expect(asked[0].steered).toBe(true);
    const log = readFileSync(join(fixture.info.dataDir, "core", "conversations", threadId, "events.ndjson"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const outcomes = log.filter((event) => event.type === "turn.settled").map((event) => event.outcome.kind);
    expect(outcomes).toEqual(["replied"]);
  } finally {
    globalThis.fetch = realFetch;
    await fixture.close();
    await removeTempDir(folder);
  }
}, hostTimeout(120_000));

/** A bot that has handed work to a teammate and is itself in a long step, when the person writes to it. Returns what
 * became of the teammate's work five seconds later, with the "answer the person first" wait set to a second and a half. */
async function writeToABotWithWorkHandedOut(sendNow = false) {
  const folder = mkdtempSync(join(tmpdir(), "perseva-core-steer-"));
  const calls = join(folder, "calls.json"), release = join(folder, "release");
  const owner = randomBytes(32).toString("base64url");
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => realFetch(input, { ...init,
    headers: { ...Object.fromEntries(new Headers(init.headers)), "x-perseva-desktop-owner": owner } });
  const fixture = await launchVerificationServer({ ...process.env, OMB_TEST_DESKTOP_OWNER_TOKEN: owner,
    FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_RELEASE: release });
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json", origin: fixture.info.url },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const newBot = async (name: string) => ((await runControlOmb(["new-bot", "--name", name, "--url", fixture.info.url])) as { bot: { id: string; activeTaskId: string } }).bot;
    const lead = await newBot("Lead");
    const checker = await newBot("Checker");
    const threadId = lead.activeTaskId;
    const transcript = async (): Promise<any[]> => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).body.messages;
    const handedOut = () => readHandoffs(fixture.info.dataDir).filter((node) => node.botId === checker.id).map((node) => node.status);
    // The lead hands the check to its teammate, then goes into a long step of its own. The teammate's step is long too.
    writeFileSync(calls, JSON.stringify([{ name: "coordinate_bots", server: "agents", input: { bot_ids: [checker.id], message: "Check the March figures against the ledger." } }, POLL]));
    expect((await api("POST", `/api/bots/${lead.id}/messages`, { text: "Have the March figures checked, and watch CI meanwhile", threadId })).status).toBe(202);
    await expect.poll(async () => (await transcript()).some((message) => message.kind === "activity" && JSON.stringify(message.tool ?? {}).includes("gh run view 42")),
      { timeout: hostTimeout(30_000) }).toBe(true);
    writeFileSync(calls, JSON.stringify([POLL]));
    await expect.poll(handedOut, { timeout: hostTimeout(30_000) }).toEqual(["running"]);

    const sent = await api("POST", `/api/bots/${lead.id}/messages`, { text: QUESTION, threadId });
    expect(sent.status).toBe(202);
    if (sendNow) {
      const replies = async () => (await transcript()).filter((message) => message.role === "bot" && message.kind === "text").length;
      const before = await replies();
      expect((await api("POST", `/api/bots/${lead.id}/send-now`, { threadId: "no-such-conversation" })).status).toBe(404);
      rmSync(calls, { force: true });
      expect((await api("POST", `/api/bots/${lead.id}/send-now`, { threadId })).body).toEqual({ ok: true, stopped: true, outcome: "stopped" });
      await expect.poll(replies, { timeout: hostTimeout(30_000) }).toBe(before + 1);
      expect((await api("POST", `/api/bots/${lead.id}/send-now`, { threadId })).body).toEqual({ ok: true, stopped: false, outcome: "read" });
      const asked = (await transcript()).filter((message) => message.role === "user" && message.text === QUESTION);
      expect(asked, "the person's message stays one row").toHaveLength(1);
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    const after = handedOut();
    const stopped = (await transcript()).filter((message) => message.kind === "activity" && String(message.tool?.name ?? "").startsWith("Stopped a step")).length;
    rmSync(calls, { force: true });
    writeFileSync(release, "");
    await expect.poll(handedOut, { timeout: hostTimeout(60_000) }).toEqual(["completed"]);
    return { after, stopped };
  } finally {
    globalThis.fetch = realFetch;
    await fixture.close();
    await removeTempDir(folder);
  }
}

it("steer-keeps-delegated-work: a message to a bot that has handed work to a teammate leaves that work running, and it finishes", async () => {
  expect(await writeToABotWithWorkHandedOut()).toEqual({ after: ["running"], stopped: 0 });
}, hostTimeout(180_000));


it("Send now on a message that waits behind a core bot's step stops that step, answers the message, and leaves the teammate's work running", async () => {
  expect(await writeToABotWithWorkHandedOut(true)).toEqual({ after: ["running"], stopped: 1 });
}, hostTimeout(180_000));
