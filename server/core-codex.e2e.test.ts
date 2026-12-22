// Copyright (c) 2026 the Perseva authors.
// The harness on Codex, through its inherited connector: the same goal tools, the same continuation by the host on a
// conversation whose engine session is open, the same prompt parts, the same reminder of a promise. The scripted Codex
// engine plays each turn's tool calls against the real tool server.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb, verificationServerEnvironment } from "../scripts/control-omb.ts";
import { waitForExit } from "./testing/cleanup.ts";

async function world() {
  const planPath = join(mkdtempSync(join(tmpdir(), "perseva-codex-")), "plan.json");
  const dumpPath = `${planPath}.dump.json`;
  writeFileSync(planPath, "{}");
  const env = { ...process.env };
  const fixture = await launchVerificationServer(env);
  let server: ChildProcess | undefined;
  // A set-up that fails part way must not leave a server running behind it.
  try {
    const { url, dataDir } = fixture.info;
    // A second connection is part of the configuration the server reads as it starts.
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const configPath = join(dataDir, "config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances.codex = { driver: "codex", config: { cli: fileURLToPath(new URL("./testing/fake-codex-app-server.ts", import.meta.url)) }, environment: { FAKE_CODEX_ROOM_PLAN: planPath, FAKE_CODEX_MODE: "resume", FAKE_CODEX_DUMP: dumpPath, FAKE_CODEX_DUMP_TURNS_ONLY: "1" } };
    writeFileSync(configPath, JSON.stringify(config));
    const log = openSync(fixture.info.logPath, "a", 0o600);
    server = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: process.cwd(), env: verificationServerEnvironment(env, dataDir, Number(new URL(url).port)), stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 30_000, interval: 250 }).toBe(true);
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const control = (args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>;
    let model = "";
    await expect.poll(async () => {
      const codex = ((await api("GET", "/api/instances")).body.instances as any[]).find((instance) => instance.instanceId === "codex");
      model = codex?.models?.options?.[0]?.id ?? "";
      return model;
    }, { timeout: 30_000, interval: 250 }).not.toBe("");
    const plan: Record<string, unknown> = {};
    return {
      close: async () => { try { await waitForExit(server, { signal: "SIGTERM" }); } finally { await fixture.close(); } },
      api, control, dataDir,
      /** The calls the scripted Codex was last sent for a turn. */
      launched: (): Array<{ method: string; params: any }> => (JSON.parse(readFileSync(dumpPath, "utf8")) as { calls: Array<{ method: string; params: any }> }).calls,
      /** A client, coming in through the receiver that is reachable from outside. */
      client: async (method: string, path: string, session?: string, body?: unknown) => {
        const outside = ((await api("GET", "/api/webhooks")).body.ingress as { baseUrl: string }).baseUrl;
        const response = await fetch(`${outside}/hooks/portal${path}`, { method, headers: { "content-type": "application/json", ...(session ? { "x-portal-session": session } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        return { status: response.status, body: await response.json() as any };
      },
      /** A bot on Codex and on the core harness, with what each of its turns does. */
      bot: async (name: string, turns: unknown[]) => {
        const { bot } = await control(["new-bot", "--name", name]);
        await control(["set-model", "--bot", bot.id, "--instance", "codex", "--model", model]);
        plan[bot.id] = { turns };
        writeFileSync(planPath, JSON.stringify(plan));
        return bot as { id: string; activeTaskId: string };
      },
      turns: (botId: string): any[] => (existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []).filter((turn) => turn.botId === botId),
      goals: (): any[] => { try { return JSON.parse(readFileSync(join(dataDir, "core", "goals.json"), "utf8")).goals; } catch { return []; } },
      events: (threadId: string): any[] => readFileSync(join(dataDir, "core", "conversations", threadId, "events.ndjson"), "utf8").trim().split("\n").map((line) => JSON.parse(line)),
      messages: async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=200`)).body.messages as any[],
    };
  } catch (error) {
    try { if (server) await waitForExit(server, { signal: "SIGTERM" }); } finally { await fixture.close(); }
    throw error;
  }
}

const step = (tool: string, args: Record<string, unknown>) => ({ tool, arguments: args });

it("on Codex a counted goal runs to done with one message from the person, each step started by the host on the open session", async () => {
  const w = await world();
  try {
    // Five items, so more than three steps in a row are the host's: a goal that was wrongly thought idle would stop here.
    const ITEMS = ["Invoice A", "Invoice B", "Invoice C", "Invoice D", "Invoice E"];
    const bot = await w.bot("Counter", [
      { steps: [step("goal_open", { objective: "Check five invoices", done_when: "all five are checked", items: ITEMS })], reply: "Starting on the five invoices." },
      ...ITEMS.slice(0, 4).map((item, index) => ({ steps: [step("goal_items", { update: [{ id: String(index + 1), status: "done" }] })], reply: `${item} is checked.` })),
      { steps: [step("goal_items", { update: [{ id: "5", status: "done" }] }), step("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "A to E match the ledger." })], reply: "All five invoices are checked." },
    ]);
    await w.control(["send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Check invoices A to E against the ledger."]);
    await expect.poll(() => w.goals()[0]?.status, { timeout: 120_000, interval: 250 }).toBe("completed");
    // The goal is finished by a tool call inside the last turn: that turn's own end is written a moment later.
    await expect.poll(() => w.events(bot.activeTaskId).filter((event) => event.type === "turn.settled").length, { timeout: 30_000, interval: 100 }).toBe(6);

    const goal = w.goals()[0];
    expect(goal.items.map((item: { status: string }) => item.status)).toEqual(["done", "done", "done", "done", "done"]);
    expect(goal.evidence).toBe("A to E match the ledger.");
    expect(goal.idleTurns).toBe(0);
    // One message from the person; the other five turns are the host's.
    const started = w.events(bot.activeTaskId).filter((event) => event.type === "turn.started").map((event) => event.purpose);
    expect(started).toEqual(["person_turn", ...Array.from({ length: 5 }, () => "goal_continuation")]);
    expect(w.events(bot.activeTaskId).filter((event) => event.type === "turn.settled").map((event) => event.outcome.kind)).toEqual(Array.from({ length: 6 }, () => "replied"));
    const turns = w.turns(bot.id);
    expect(turns).toHaveLength(6);
    // The first turn starts the engine's session and every later one resumes it: the host's steps run on the open session.
    expect(turns.map((turn) => turn.resumedThread ?? null)).toEqual([null, ...Array.from({ length: 5 }, () => turns[1].resumedThread)]);
    expect(turns[1].resumedThread).toBeTruthy();
    // Each continuation says where the goal stands, and every tool call was taken.
    expect(JSON.stringify(turns[1].prompt)).toContain("Goal continues. Done 0 of 5. Next: Invoice A.");
    expect(JSON.stringify(turns[5].prompt)).toContain("Done 4 of 5. Next: Invoice E.");
    for (const turn of turns) for (const entry of turn.evidence ?? []) expect(entry.response?.result?.isError ?? false, JSON.stringify(entry).slice(0, 300)).toBe(false);
    // The prompt is the one the harness composes, whichever engine reads it.
    const told = `${turns[0].system}\n${JSON.stringify(turns[0].prompt)}`;
    for (const heading of ["# Goals and tasks", "# Asking", "# Keeping what matters", "# How you work"]) expect(told).toContain(heading);
    // Codex gives a bot no tool to ask the person with inside a step, so it is not told to call one.
    expect(told).toContain("# Asking\nYour AI cannot ask the person anything while a step runs");
    expect(told).not.toContain("call ask_user");
    // The person sees the goal's card, finished, and the six replies to their one message.
    const rows = await w.messages(bot.activeTaskId);
    expect(rows.filter((row) => row.kind === "goal.run").at(-1)?.goalRun).toMatchObject({ status: "completed" });
    expect(rows.filter((row) => row.role === "bot" && row.kind === "text").map((row) => row.text).slice(-6)).toEqual(["Starting on the five invoices.", "Invoice A is checked.", "Invoice B is checked.", "Invoice C is checked.", "Invoice D is checked.", "All five invoices are checked."]);
    expect(rows.filter((row) => row.role === "user")).toHaveLength(1);
  } finally {
    await w.close();
  }
}, 300_000);

it("on Codex a reply that ends on a promise with nothing arranged is followed up once by the host", async () => {
  const w = await world();
  const PROMISE = "On it. I'll put the report together and send it over shortly.";
  try {
    const bot = await w.bot("Keeper", [
      { reply: PROMISE },
      { reply: "Here is the March report: revenue rose 4%." },
    ]);
    await w.control(["send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Please put together the March report."]);
    const replies = async () => {
      const rows = await w.messages(bot.activeTaskId);
      return rows.slice(rows.findIndex((row) => row.role === "user") + 1).filter((row) => row.role === "bot" && row.kind === "text").map((row) => row.text);
    };
    await expect.poll(replies, { timeout: 90_000, interval: 250 }).toEqual([PROMISE, "Here is the March report: revenue rose 4%."]);
    const turns = w.turns(bot.id);
    expect(turns).toHaveLength(2);
    expect(JSON.stringify(turns[1].prompt)).toContain("You said you would do more. Do it now, or arrange it with a goal, a wait or a routine.");
    expect(w.events(bot.activeTaskId).filter((event) => event.type === "turn.started").map((event) => event.purpose)).toEqual(["person_turn", "promise_nudge"]);
    expect(w.events(bot.activeTaskId).filter((event) => event.type === "turn.promised")).toHaveLength(1);
    // The person sees nothing of the reminder, and a third turn never comes: the plan has none, and one would fail loudly.
    expect((await w.messages(bot.activeTaskId)).some((row) => String(row.text ?? "").includes("You said you would do more"))).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(w.turns(bot.id)).toHaveLength(2);
    expect(await replies()).toHaveLength(2);
  } finally {
    await w.close();
  }
}, 300_000);

it("on Codex a client's room kept from writing files runs in the read-only sandbox, and with files given back it runs as before", async () => {
  const w = await world();
  try {
    const bot = await w.bot("Roomkeeper", [{ steps: [], reply: "Here is the summary." }, { steps: [], reply: "Here it is again." }, { steps: [], reply: "And once more." }]);
    expect((await w.api("PATCH", "/api/config", { core: { clientEngines: "any" } })).status).toBe(200);
    const made = await w.api("POST", "/api/clients/invitations", { botId: bot.id, email: "ana@client.test", choice: "chat" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const share = made.body.share as { id: string };
    const session = (await w.client("POST", "/accept", undefined, { token: made.body.token })).body.session as string;
    const read = async () => (await w.client("GET", `/shares/${share.id}/messages`, session)).body as { lines: unknown[]; working: boolean };
    /** One message from the client, and how Codex was told to run its turn. */
    const sandboxFor = async (text: string, lines: number) => {
      expect((await w.client("POST", `/shares/${share.id}/messages`, session, { text })).status).toBe(202);
      await expect.poll(async () => (await read()).lines.length, { timeout: 60_000, interval: 250 }).toBe(lines);
      await expect.poll(async () => (await read()).working, { timeout: 30_000, interval: 250 }).toBe(false);
      const calls = w.launched();
      const thread = calls.find((call) => call.method === "thread/start" || call.method === "thread/resume")!.params;
      const turn = calls.find((call) => call.method === "turn/start")!.params;
      expect(turn.environments, "a client's turn has no shell").toEqual([]);
      return { thread: thread.sandbox, turn: turn.sandboxPolicy?.type, asks: turn.approvalPolicy };
    };
    expect(await sandboxFor("Summarise the report", 2)).toMatchObject({ turn: "workspaceWrite" });

    // Before this, a Codex bot's room could not be kept from anything: the owner's switch was refused.
    const kept = await w.api("PATCH", `/api/clients/shares/${share.id}`, { off: ["files"] });
    expect(kept.status, JSON.stringify(kept.body)).toBe(200);
    expect(kept.body.share.off).toEqual(["files"]);
    expect(await sandboxFor("Write it to a file", 4)).toEqual({ thread: "read-only", turn: "readOnly", asks: "never" });

    expect((await w.api("PATCH", `/api/clients/shares/${share.id}`, { off: [] })).body.share.off).toEqual([]);
    expect(await sandboxFor("And now?", 6)).toMatchObject({ turn: "workspaceWrite" });
  } finally {
    await w.close();
  }
}, 240_000);
