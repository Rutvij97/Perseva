// Copyright (c) 2026 the Perseva authors.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { overBudget } from "../core/testing/budgets.ts";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";

const agents = (name: string, input: Record<string, unknown>) => ({ name, server: "agents", input });

function scriptTurns(turns: unknown[][]): string {
  const dir = mkdtempSync(join(tmpdir(), "perseva-bench-turns-"));
  turns.forEach((calls, index) => writeFileSync(join(dir, `${index + 1}.json`), JSON.stringify(calls)));
  return dir;
}

async function world(env: NodeJS.ProcessEnv) {
  const fixture = await launchVerificationServer({ ...process.env, ...env });
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  return {
    fixture, api, dataDir,
    control: (args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>,
    goals: (): any[] => { try { return JSON.parse(readFileSync(join(dataDir, "core", "goals.json"), "utf8")).goals; } catch { return []; } },
    card: async (threadId: string) => ((await api("GET", `/api/threads/${threadId}/messages?limit=200`)).body.messages as any[]).filter((message) => message.kind === "goal.run")[0]?.goalRun,
  };
}

const turnsPlayed = (dir: string) => (existsSync(join(dir, "turn")) ? Number(readFileSync(join(dir, "turn"), "utf8")) : 0);

it("goal-no-progress-pauses: three steps that do nothing pause the goal with its reason, and Resume carries it on", async () => {
  const dir = scriptTurns([
    [agents("goal_open", { objective: "Send two applications", done_when: "two sent", items: ["first", "second"] })],
    [], [], [],
    [agents("goal_items", { update: [{ id: "1", status: "done" }] })],
    [agents("goal_items", { update: [{ id: "2", status: "done" }] })],
    [agents("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "Two receipts" })],
  ]);
  const w = await world({ FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  try {
    const { bot } = (await w.api("POST", "/api/bots", { name: "Idler" })).body;
    await w.control(["send", "--bot", bot.id, "--text", "Send two applications"]);

    await expect.poll(() => w.goals()[0]?.status, { timeout: 120_000, interval: 250 }).toBe("paused");
    expect(w.goals()[0]).toMatchObject({ pauseReason: "no-progress", pauseWhy: { code: "no-progress", turns: 3 } });
    expect(turnsPlayed(dir)).toBe(4);
    expect(await w.card(bot.threadId)).toMatchObject({ status: "paused", detail: "No progress in 3 turns. Resume with more direction.", list: { done: 0, total: 2, can: { resume: true } } });
    // Paused means paused: nothing more is asked of the engine.
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(turnsPlayed(dir)).toBe(4);

    expect((await w.api("POST", `/api/goals/${w.goals()[0].id}/resume`)).status).toBe(200);
    await expect.poll(() => w.goals()[0]?.status, { timeout: 120_000, interval: 250 }).toBe("completed");
    expect(turnsPlayed(dir)).toBe(7);
    const said = ((await w.api("GET", `/api/threads/${bot.threadId}/messages?limit=200`)).body.messages as any[]).filter((message) => message.role === "user" && message.kind === "text").map((message) => message.text);
    expect(said).toEqual(["Send two applications"]);
  } finally {
    await w.fixture.close();
  }
}, 300_000);

it("goal-survives-compaction and terse-follow-up-after-compaction: after the engine folds its history, the next turn still holds the goal, what is left of it, and what the work is about", async () => {
  const dir = scriptTurns([
    [
      agents("note", { kind: "state", text: "Preparing the March report for Northwind; the figures are in ledger.xlsx" }),
      agents("note", { kind: "decision", text: "Use the audited figures, not the draft" }),
      agents("goal_open", { objective: "Send the March report to Northwind", done_when: "sent and acknowledged", items: ["draft the report", "check the totals", "send it"] }),
    ],
    [agents("goal_items", { update: [{ id: "1", status: "done" }] })],
    [agents("goal_items", { update: [{ id: "2", status: "done" }] })],
    [agents("goal_items", { update: [{ id: "3", status: "done" }] })],
    [agents("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "Sent; Northwind replied at 14:02" })],
    [],
  ]);
  const prompts = join(mkdtempSync(join(tmpdir(), "perseva-bench-prompts-")), "prompts.jsonl");
  const turnState = join(mkdtempSync(join(tmpdir(), "perseva-bench-state-")), "turns");
  // From its second turn on, the engine folds its history before every turn: the worst case for anything kept only there.
  const w = await world({ FAKE_CLAUDE_TOOL_CALLS_DIR: dir, FAKE_CLAUDE_COMPACT: "1", FAKE_CLAUDE_TURN_STATE: turnState, FAKE_CLAUDE_PROMPTS: prompts });
  try {
    const { bot } = (await w.api("POST", "/api/bots", { name: "Keeper" })).body;
    await w.control(["send", "--bot", bot.id, "--text", "Send the March report to Northwind"]);
    await expect.poll(() => w.goals()[0]?.status, { timeout: 180_000, interval: 250 }).toBe("completed");

    const received = () => readFileSync(prompts, "utf8").trim().split("\n").map((line) => JSON.stringify(JSON.parse(line)));
    const steps = received();
    expect(steps).toHaveLength(5);
    // Every step after a compaction is told the goal again, with the count as it then stands and only what is left.
    for (const [index, done] of [[2, 1], [3, 2], [4, 3]] as const) {
      const step = steps[index]!;
      expect(step, `step ${index + 1}`).toContain("Objective: Send the March report to Northwind");
      expect(step, `step ${index + 1}`).toContain(`Progress: ${done} of 3 done.`);
      expect(step, `step ${index + 1}`).toContain("State of the work: Preparing the March report for Northwind; the figures are in ledger.xlsx");
      expect(step, `step ${index + 1}`).toContain("Use the audited figures, not the draft");
    }
    expect(steps[2]).toContain("- check the totals (2)");
    expect(steps[2]).toContain("- send it (3)");
    expect(steps[2]).not.toContain("- draft the report (1)");
    expect(steps[3]).not.toContain("- check the totals (2)");

    // The goal is marked finished a moment before its last turn ends. A message sent in that moment joins the turn still
    // running, as the bare words it is; this check is of a message that starts a turn of its own, so it waits for the bot.
    await expect.poll(async () => ((await w.api("GET", "/api/bots?messages=0")).body.bots as Array<{ id: string; busy?: boolean }>).find((one) => one.id === bot.id)?.busy ?? false, { timeout: 60_000, interval: 100 }).toBe(false);
    // Two words from the person, after all that folding, still reach a turn that knows the subject.
    await w.control(["send", "--bot", bot.id, "--text", "And April?"]);
    expect((await w.control(["wait", "--bot", bot.id, "--timeout", "60"])).status).toBe("settled");
    const followUp = received().at(-1)!;
    expect(followUp).toContain("And April?");
    expect(followUp).toContain("State of the work: Preparing the March report for Northwind");
    expect(followUp).toContain("Use the audited figures, not the draft");
    // The finished goal is not carried as if it were still open.
    expect(followUp).not.toContain("Objective: Send the March report to Northwind");
  } finally {
    await w.fixture.close();
  }
}, 420_000);

it("prompt-shape: the prompt a core bot's turn is given has a heading for every part, says no rule twice, and stays inside its budget", async () => {
  const dir = scriptTurns([[agents("goal_open", { objective: "Shape check", done_when: "checked", items: ["look"] })], [agents("goal_items", { update: [{ id: "1", status: "done" }] })], [agents("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "looked" })]]);
  const w = await world({ FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  try {
    const { bot } = (await w.api("POST", "/api/bots", { name: "Shaper" })).body;
    expect((await w.api("PATCH", `/api/bots/${bot.id}`, { soul: "Speak plainly." })).status).toBe(200);
    await w.control(["send", "--bot", bot.id, "--text", "Shape check"]);
    await expect.poll(() => w.goals()[0]?.status, { timeout: 120_000, interval: 250 }).toBe("completed");
    const prompt = String(JSON.parse(readFileSync(w.fixture.fixtureDumpPath, "utf8")).systemPrompt);

    // Every part sits under a heading of its own, and the text opens with one.
    expect(prompt.startsWith("# ")).toBe(true);
    const headings = [...prompt.matchAll(/^# (.+)$/gm)].map((match) => match[1]!);
    expect(headings.length).toBeGreaterThan(8);
    expect(new Set(headings).size, `a heading appears twice: ${headings.join(" | ")}`).toBe(headings.length);
    for (const own of ["Goals and tasks", "Asking", "Keeping what matters", "Your soul", "How you work"]) expect(headings).toContain(own);
    // The harness's own rules close the stable part, in their order, so what comes last wins.
    const stableEnd = headings.indexOf("How you work");
    expect(headings.slice(stableEnd - 5, stableEnd + 1)).toEqual(["Goals and tasks", "Asking", "Keeping what matters", "Your soul", "Teammates", "How you work"]);

    // No rule is said twice: no sentence of any length appears in two places.
    const sentences = prompt.split(/(?<=[.!?])\s+|\n+/).map((sentence) => sentence.trim().replace(/\s+/g, " ")).filter((sentence) => sentence.length >= 60);
    const seen = new Map<string, number>();
    for (const sentence of sentences) seen.set(sentence, (seen.get(sentence) ?? 0) + 1);
    expect([...seen].filter(([, count]) => count > 1).map(([sentence]) => sentence)).toEqual([]);

    // Each part, and the whole, is inside the line drawn for a new bot's prompt; a part nobody budgeted fails here.
    expect(overBudget(prompt)).toEqual([]);
    // The harness says long commands and skills in its own words, which do not tell the bot the opposite of what it does.
    expect(prompt).toContain("start it with run_command and go on with other work");
    expect(prompt).not.toContain("keep the command in the foreground");
    expect(prompt).not.toContain("answer them first");
    console.info(`prompt-shape: ${prompt.length} characters, ${headings.length} parts`);
  } finally {
    await w.fixture.close();
  }
}, 240_000);

it("engine-surface-clean: a bot's turn is launched without the engine's own scheduler and the skills it ships with", async () => {
  const w = await world({});
  const launched = (): { off: string[]; settings: Record<string, unknown> } => {
    const dump = JSON.parse(readFileSync(w.fixture.fixtureDumpPath, "utf8")) as { argv: string[]; settings?: Record<string, unknown> };
    const at = dump.argv.indexOf("--disallowedTools");
    return { off: at < 0 ? [] : dump.argv[at + 1]!.split(","), settings: dump.settings ?? {} };
  };
  const turn = async (botId: string, text: string) => {
    const before = existsSync(w.fixture.fixtureDumpPath) ? readFileSync(w.fixture.fixtureDumpPath, "utf8") : "";
    await w.control(["send", "--bot", botId, "--text", text]);
    await expect.poll(() => (existsSync(w.fixture.fixtureDumpPath) ? readFileSync(w.fixture.fixtureDumpPath, "utf8") : ""), { timeout: 60_000, interval: 200 }).not.toBe(before);
    await expect.poll(() => JSON.stringify(JSON.parse(readFileSync(w.fixture.fixtureDumpPath, "utf8")).prompt ?? ""), { timeout: 30_000, interval: 200 }).toContain(text);
    return launched();
  };
  const SCHEDULING = ["CronCreate", "CronDelete", "CronList", "Monitor", "RemoteTrigger", "PushNotification", "SendMessage"];
  try {
    const core = (await w.api("POST", "/api/bots", { name: "Clean" })).body.bot;

    const clean = await turn(core.id, "First surface check");
    for (const tool of SCHEDULING) expect(clean.off).toContain(tool);
    // The skills the engine ships with go by the engine's own switch, not by a list of names that ages with it.
    expect(clean.settings.disableBundledSkills).toBe(true);
    expect(clean.settings.skillOverrides).toEqual({ design: "off", doctor: "off", "plugin-authoring": "off" });
    for (const tool of ["EnterWorktree", "ExitWorktree", "NotebookEdit", "DesignSync"]) expect(clean.off).toContain(tool);
    expect(clean.off.some((rule) => rule.startsWith("Skill("))).toBe(false);
    // What the bot does its work with is still there: nothing of its own is on the list.
    for (const needed of ["Read", "Write", "Edit", "Bash", "Skill", "WebSearch", "mcp__agents", "mcp__ogb"]) expect(clean.off).not.toContain(needed);

    // A bot the owner gave a folder to work in keeps the engine's skills and its tools for code; only the
    // second scheduler goes.
    expect((await w.api("PATCH", `/api/bots/${core.id}`, { cwd: w.dataDir })).status).toBe(200);
    const coding = await turn(core.id, "Third surface check");
    for (const tool of SCHEDULING) expect(coding.off).toContain(tool);
    expect(coding.off).not.toContain("EnterWorktree");
    expect(coding.settings.disableBundledSkills).toBeUndefined();
  } finally {
    await w.fixture.close();
  }
}, 240_000);

it("promise-is-not-done: a reply that ends on a promise with nothing arranged is followed up once, out of the person's sight", async () => {
  const dir = mkdtempSync(join(tmpdir(), "perseva-bench-promise-"));
  const prompts = join(dir, "prompts.jsonl");
  const PROMISE = "On it. I'll put the report together and send it over shortly.";
  const NUDGE = "You said you would do more. Do it now, or arrange it with a goal, a wait or a routine.";
  const w = await world({
    FAKE_CLAUDE_PROMPTS: prompts, FAKE_CLAUDE_REPLY_STATE: join(dir, "reply"), FAKE_CLAUDE_TOOL_CALLS: "[]",
    FAKE_CLAUDE_REPLIES: JSON.stringify([PROMISE, "Here is the March report: revenue rose 4%.", PROMISE, "Unexpected fourth turn."]),
  });
  const sent = () => (existsSync(prompts) ? readFileSync(prompts, "utf8").trim().split("\n").filter(Boolean) : []);
  const messages = async (threadId: string) => (await w.api("GET", `/api/threads/${threadId}/messages?limit=200`)).body.messages as { role: string; kind: string; text?: string }[];
  /** What the bot said in the conversation after the person's message, as the person reads it. */
  const replies = async (threadId: string) => {
    const all = await messages(threadId);
    return all.slice(all.findIndex((message) => message.role === "user") + 1).filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text);
  };
  try {
    const core = (await w.api("POST", "/api/bots", { name: "Keeper" })).body.bot;

    await w.control(["send", "--bot", core.id, "--text", "Please put together the March report."]);
    // The promise is not left as the end of it: the bot is told, once, and then does the work.
    await expect.poll(() => sent().filter((line) => line.includes(NUDGE)).length, { timeout: 90_000, interval: 250 }).toBe(1);
    await expect.poll(() => replies(core.threadId), { timeout: 60_000, interval: 250 }).toEqual([PROMISE, "Here is the March report: revenue rose 4%."]);
    // The person sees the two replies and nothing of the reminder, which is the host's own.
    expect((await messages(core.threadId)).some((message) => (message.text ?? "").includes("You said you would do more"))).toBe(false);
    const events = readFileSync(join(w.dataDir, "core", "conversations", core.threadId, "events.ndjson"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { type: string; purpose?: string });
    expect(events.filter((event) => event.type === "turn.promised")).toHaveLength(1);
    expect(events.filter((event) => event.type === "turn.started").map((event) => event.purpose)).toEqual(["person_turn", "promise_nudge"]);

    // The step the app started is not itself held to a promise: nothing more starts.
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    expect(sent().filter((line) => line.includes(NUDGE))).toHaveLength(1);
    expect(await replies(core.threadId)).toHaveLength(2);
  } finally {
    await w.fixture.close();
  }
}, 300_000);
