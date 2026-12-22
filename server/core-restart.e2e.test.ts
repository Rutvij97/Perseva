// Copyright (c) 2026 the Perseva authors.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb, verificationServerEnvironment } from "../scripts/control-omb.ts";
import { waitForExit } from "./testing/cleanup.ts";

const agents = (name: string, input: Record<string, unknown>) => ({ name, server: "agents", input });

function scriptTurns(turns: unknown[][]): string {
  const dir = mkdtempSync(join(tmpdir(), "perseva-restart-turns-"));
  turns.forEach((calls, index) => writeFileSync(join(dir, `${index + 1}.json`), JSON.stringify(calls)));
  return dir;
}

/** A real server that can be stopped and started again on the same data folder and ports, as a restart of the app is. */
async function world(extra: NodeJS.ProcessEnv) {
  const env = { ...process.env, ...extra };
  const fixture = await launchVerificationServer(env);
  const { url, dataDir } = fixture.info;
  let restarted: ChildProcess | undefined;
  const call = async (base: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const api = (method: string, path: string, body?: unknown) => call(url, method, path, body, { origin: url });
  const outside = ((await api("GET", "/api/webhooks")).body.ingress as { baseUrl: string }).baseUrl;
  return {
    fixture, dataDir, api,
    client: (method: string, path: string, session: string, body?: unknown) => call(outside, method, `/hooks/portal${path}`, body, session ? { "x-portal-session": session } : {}),
    control: (args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>,
    goals: (): any[] => { try { return JSON.parse(readFileSync(join(dataDir, "core", "goals.json"), "utf8")).goals; } catch { return []; } },
    restart: async () => {
      await waitForExit(restarted ?? fixture.child, { signal: "SIGTERM" });
      const log = openSync(fixture.info.logPath, "a", 0o600);
      restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
        cwd: process.cwd(), env: verificationServerEnvironment(env, dataDir, Number(new URL(url).port)), stdio: ["ignore", log, log],
      });
      closeSync(log);
      await expect.poll(async () => {
        try { return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
      }, { timeout: 30_000, interval: 250 }).toBe(true);
    },
    close: async () => {
      try { if (restarted) await waitForExit(restarted, { signal: "SIGTERM" }); } finally { await fixture.close(); }
    },
  };
}

it("a restart in the middle of a goal, with a question open and a client signed in, leaves everything true and resumable", async () => {
  const dir = scriptTurns([
    [agents("goal_open", { objective: "Close the March books", done_when: "all three filed", items: ["reconcile", "review", "file"] })],
    [agents("note", { kind: "decision", text: "Use the audited figures" }), agents("goal_items", { update: [{ id: "1", status: "done", note: "matched to the bank" }] })],
    [{ name: "ask_user", server: "ogb", input: { question: "Which account should I file under?", choices: ["Work", "Home"] } }],
    [agents("goal_items", { update: [{ id: "2", status: "done" }] })],
    [agents("goal_items", { update: [{ id: "3", status: "done" }] })],
    [agents("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "Three filed; receipts 1 to 3" })],
  ]);
  const w = await world({ FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  try {
    const { bot } = (await w.api("POST", "/api/bots", { name: "Keeper" })).body;
    const invited = (await w.api("POST", "/api/clients/invitations", { botId: bot.id, email: "ana@client.test", choice: "comment", conversationId: bot.threadId })).body;
    const session = (await w.client("POST", "/accept", "", { token: invited.token })).body.session as string;
    expect((await w.client("POST", `/shares/${invited.share.id}/comments`, session, { text: "Before the restart" })).status).toBe(201);

    await w.control(["send", "--bot", bot.id, "--text", "Close the March books"]);
    await expect.poll(() => w.goals()[0]?.waitingOn?.kind, { timeout: 90_000, interval: 250 }).toBe("person");
    expect(w.goals()[0].items.map((item: any) => item.status)).toEqual(["done", "open", "open"]);
    const turnsBefore = Number(readFileSync(join(dir, "turn"), "utf8"));
    expect(turnsBefore).toBe(3);

    await w.restart();

    // The goal is paused with its list intact and waits on nothing: the question died with its turn.
    const [paused] = w.goals();
    expect(paused).toMatchObject({ status: "paused", pauseWhy: { code: "restart" }, objective: "Close the March books" });
    expect(paused.waitingOn).toBeUndefined();
    expect(paused.items.map((item: any) => [item.status, item.note ?? null])).toEqual([["done", "matched to the bank"], ["open", null], ["open", null]]);
    const card = async () => ((await w.api("GET", `/api/threads/${bot.threadId}/messages?limit=200`)).body.messages as any[]).filter((message) => message.kind === "goal.run");
    await expect.poll(async () => (await card())[0]?.goalRun.status, { timeout: 20_000, interval: 250 }).toBe("paused");
    expect((await card())[0].goalRun).toMatchObject({ detail: "The app restarted. Resume to continue.", list: { done: 1, total: 3, can: { pause: false, resume: true, stop: true } } });
    expect(await card()).toHaveLength(1);

    // The record says what happened to the turn that was cut, once, and that its question is closed.
    const log = () => readFileSync(join(w.dataDir, "core", "conversations", bot.threadId, "events.ndjson"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const asked = log().find((event) => event.type === "question.opened");
    expect(log().filter((event) => event.type === "turn.settled" && event.outcome.kind === "failed" && event.outcome.failure === "restart")).toHaveLength(1);
    expect(log().filter((event) => event.type === "question.answered" && event.questionId === asked.questionId)).toMatchObject([{ status: "skipped" }]);

    // Nothing runs on its own after a restart.
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(Number(readFileSync(join(dir, "turn"), "utf8"))).toBe(turnsBefore);

    // The client is still signed in, their share and their note are still there, and they still reach nothing else.
    expect((await w.client("GET", "/shares", session)).body.shares.map((share: any) => share.id)).toEqual([invited.share.id]);
    expect((await w.client("GET", `/shares/${invited.share.id}/comments`, session)).body.comments.map((note: any) => note.text)).toEqual(["Before the restart"]);
    expect((await w.client("GET", `/shares/${invited.share.id}/messages`, session)).status).toBe(404);
    expect((await w.client("GET", "/shares", "a-guess")).status).toBe(401);

    // Resume carries it to done, with what was decided before the restart still in view and no question said to be open.
    expect((await w.api("POST", `/api/goals/${paused.id}/resume`)).body).toMatchObject({ goal: { status: "working" } });
    await expect.poll(() => w.goals()[0]?.status, { timeout: 120_000, interval: 250 }).toBe("completed");
    expect(w.goals()[0]).toMatchObject({ evidence: "Three filed; receipts 1 to 3" });
    expect(w.goals()[0].items.map((item: any) => item.status)).toEqual(["done", "done", "done"]);
    expect(Number(readFileSync(join(dir, "turn"), "utf8"))).toBe(6);
    const dump = JSON.parse(readFileSync(w.fixture.fixtureDumpPath, "utf8"));
    expect(dump.systemPrompt).toContain("Decisions made here (newest first):\n- Use the audited figures");
    expect(dump.systemPrompt).not.toContain("Waiting on the person");
    const said = ((await w.api("GET", `/api/threads/${bot.threadId}/messages?limit=200`)).body.messages as any[]).filter((message) => message.role === "user" && message.kind === "text").map((message) => message.text);
    expect(said).toEqual(["Close the March books"]);

    // A second restart with nothing running changes nothing and pauses nothing.
    await w.restart();
    expect(w.goals()[0]).toMatchObject({ status: "completed" });
    expect((await w.client("GET", "/shares", session)).status).toBe(200);
  } finally {
    await w.close();
  }
}, 420_000);
