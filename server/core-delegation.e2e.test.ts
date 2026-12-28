// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlPsv } from "../scripts/control-psv.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const agents = (name: string, input: Record<string, unknown>) => ({ name, server: "agents", input });

/** A lead that hands one piece of work to a teammate on the harness. The scripted engine counts turns across bots: the
 * first is the lead's, the second the teammate's, the third the lead's again when it is resumed. */
async function world(teammateSays: unknown[]) {
  const dir = mkdtempSync(join(tmpdir(), "perseva-core-delegation-"));
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const newBot = async (name: string) => ((await runControlPsv(["new-bot", "--name", name, "--url", url])) as { bot: { id: string; activeTaskId: string } }).bot;
  const lead = await newBot("Lead");
  const checker = await newBot("Checker");
  writeFileSync(join(dir, "1.json"), JSON.stringify([agents("coordinate_bots", { bot_ids: [checker.id], message: "Check the March figures against the ledger." })]));
  writeFileSync(join(dir, "2.json"), JSON.stringify(teammateSays));
  const handed = () => readHandoffs(dataDir).filter((node) => node.botId === checker.id);
  const dump = () => JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { prompt: unknown };
  expect((await api("POST", `/api/bots/${lead.id}/messages`, { text: "Have the March figures checked.", threadId: lead.activeTaskId })).status).toBe(202);
  return { fixture, api, lead, checker, handed, dump };
}

it("a teammate's report with report_result is what the requester is given, whatever the words of its reply", async () => {
  const w = await world([agents("report_result", { status: "done", summary: "The March figures match the ledger. MARK-7731", evidence: "ledger.xlsx rows 2 to 41" })]);
  try {
    await expect.poll(() => w.handed().map((node) => node.status), { timeout: hostTimeout(60_000), interval: 250 }).toEqual(["completed"]);
    const [node] = w.handed();
    expect(node!.result).toBe("The March figures match the ledger. MARK-7731\n\nEvidence: ledger.xlsx rows 2 to 41");
    // The lead is resumed with the report, not with the teammate's closing words.
    await expect.poll(() => JSON.stringify(w.dump().prompt), { timeout: hostTimeout(60_000), interval: 250 }).toContain("MARK-7731");
    expect(JSON.stringify(w.dump().prompt)).toContain("Evidence: ledger.xlsx rows 2 to 41");
  } finally {
    await w.fixture.close();
  }
}, hostTimeout(180_000));

it("a teammate's question with ask_requester goes to its requester, which is resumed with it, and the work then finishes", async () => {
  const w = await world([agents("ask_requester", { question: "Net or gross figures? MARK-5521", default: "net" })]);
  try {
    const lead = async () => ((await w.api("GET", `/api/threads/${w.lead.activeTaskId}/messages?limit=100`)).body.messages as any[]).filter((message) => message.kind === "activity").map((message) => String(message.tool?.name ?? ""));
    await expect.poll(lead, { timeout: hostTimeout(60_000), interval: 250 }).toContain("Resumed with a question from Checker, reviewing");
    await expect.poll(() => w.handed().map((node) => [node.status, node.executions]), { timeout: hostTimeout(60_000), interval: 250 }).toEqual([["completed", 2]]);
    const said = ((await w.api("GET", `/api/threads/${w.checker.activeTaskId}/messages?limit=100`)).body.messages as any[]).filter((message) => message.role === "bot" && message.kind === "text").map((message) => String(message.text));
    expect(said.join("\n")).not.toMatch(/NEEDS INPUT/i);
  } finally {
    await w.fixture.close();
  }
}, hostTimeout(180_000));

it("a question the teammate says only the person can answer is not the requester's to answer: the work parks on it", async () => {
  const w = await world([agents("ask_requester", { question: "Which ledger should I open? MARK-9917", person_only: true })]);
  try {
    await expect.poll(() => w.handed().map((node) => node.question), { timeout: hostTimeout(60_000), interval: 250 }).toEqual(["Which ledger should I open? MARK-9917"]);
    // The requester is told of it, and what it says back is not taken for the person's answer: the work stays where it is.
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    expect(w.handed()[0]).toMatchObject({ status: "waiting", executions: 1, question: "Which ledger should I open? MARK-9917" });
  } finally {
    await w.fixture.close();
  }
}, hostTimeout(180_000));

it("the two tools are refused in a turn nobody handed over", async () => {
  const dir = mkdtempSync(join(tmpdir(), "perseva-core-delegation-own-"));
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  try {
    const { url } = fixture.info;
    const bot = ((await runControlPsv(["new-bot", "--name", "Solo", "--url", url])) as { bot: { id: string; activeTaskId: string } }).bot;
    const api = async (method: string, path: string, body?: unknown) => (await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json() as Promise<any>;
    writeFileSync(join(dir, "1.json"), JSON.stringify([agents("report_result", { status: "done", summary: "x" })]));
    await runControlPsv(["send", "--bot", bot.id, "--text", "Hello", "--url", url]);
    expect(await runControlPsv(["wait", "--bot", bot.id, "--timeout", "60", "--url", url])).toMatchObject({ status: "settled" });
    const rows = (await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=100`)).messages as any[];
    const call = rows.find((row) => row.kind === "activity" && JSON.stringify(row.tool ?? {}).includes("report_result"));
    expect(call?.tool?.ok, "the call is refused").toBe(false);
  } finally {
    await fixture.close();
  }
}, hostTimeout(180_000));

it("a goal hands work to a teammate from its second step too, waits for the report, and then goes on to the end", async () => {
  const dir = mkdtempSync(join(tmpdir(), "perseva-core-delegation-goal-"));
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  try {
    const { url, dataDir } = fixture.info;
    const newBot = async (name: string) => ((await runControlPsv(["new-bot", "--name", name, "--url", url])) as { bot: { id: string; activeTaskId: string } }).bot;
    const lead = await newBot("Lead"), checker = await newBot("Checker");
    const turns = [
      [agents("goal_open", { objective: "Close the March books", done_when: "figures checked and summary written", items: ["have the figures checked", "write the summary"] })],
      // The step the host starts by itself: before, it had no record to hand work on from and the call was refused.
      [agents("coordinate_bots", { bot_ids: [checker.id], message: "Check the March figures against the ledger." })],
      [agents("report_result", { status: "done", summary: "The March figures match the ledger. MARK-4402" })],
      [agents("goal_items", { update: [{ id: "1", status: "done", note: "MARK-4402" }] })],
      [agents("goal_items", { update: [{ id: "2", status: "done" }] })],
      [agents("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "Checker's report MARK-4402 and the summary" })],
    ];
    turns.forEach((calls, index) => writeFileSync(join(dir, `${index + 1}.json`), JSON.stringify(calls)));
    const goals = (): any[] => { try { return JSON.parse(readFileSync(join(dataDir, "core", "goals.json"), "utf8")).goals; } catch { return []; } };
    await runControlPsv(["send", "--bot", lead.id, "--text", "Close the March books.", "--url", url]);
    await expect.poll(() => readHandoffs(dataDir).filter((node) => node.botId === checker.id).map((node) => node.status), { timeout: hostTimeout(90_000), interval: 250 }).toEqual(["completed"]);
    await expect.poll(() => goals()[0]?.status, { timeout: hostTimeout(90_000), interval: 250 }).toBe("completed");
    // One turn each: no step ran twice, and none was started beside the teammate's work.
    expect(Number(readFileSync(join(dir, "turn"), "utf8"))).toBe(turns.length);
  } finally {
    await fixture.close();
  }
}, hostTimeout(240_000));

it("a card a goal's second step raises holds that step and the goal, and answering it carries the goal on to the end", async () => {
  const dir = mkdtempSync(join(tmpdir(), "perseva-core-delegation-card-"));
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  try {
    const { url, dataDir } = fixture.info;
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const goals = (): any[] => { try { return JSON.parse(readFileSync(join(dataDir, "core", "goals.json"), "utf8")).goals; } catch { return []; } };
    const bot = ((await runControlPsv(["new-bot", "--name", "Postie", "--url", url])) as { bot: { id: string; activeTaskId: string } }).bot;
    const turns = [
      [agents("goal_open", { objective: "Read today's mail", done_when: "mail read", items: ["get the password", "read the mail"] })],
      [agents("request_credential", { label: "Mailbox password", reason: "To read the mail.", delivery: "ref" })],
      [agents("goal_items", { update: [{ id: "1", status: "done" }] })],
      [agents("goal_items", { update: [{ id: "2", status: "done" }] })],
      [agents("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "The mailbox opened and today's mail was read" })],
    ];
    turns.forEach((calls, index) => writeFileSync(join(dir, `${index + 1}.json`), JSON.stringify(calls)));
    await runControlPsv(["send", "--bot", bot.id, "--text", "Read today's mail.", "--url", url]);
    // The step the host started has a record of its own, that record is held on the card, and the goal waits with it.
    const held = () => readHandoffs(dataDir).find((node) => node.threadId === bot.activeTaskId && node.hostStep && node.status === "waiting" && node.cards?.length === 1);
    await expect.poll(() => Boolean(held()), { timeout: hostTimeout(90_000), interval: 250 }).toBe(true);
    const parked = held()!;
    await expect.poll(() => goals()[0]?.waitingOn?.kind, { timeout: hostTimeout(20_000), interval: 250 }).toBe("sign-in");
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(Number(readFileSync(join(dir, "turn"), "utf8")), "no step is started beside the open card").toBe(2);
    const card = ((await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=200`)).body.messages as any[]).find((message) => message.id === parked.cards![0]);
    expect(card).toMatchObject({ kind: "secret" });
    expect((await api("POST", `/api/bots/${bot.id}/secret-cards/${card.id}/save`, { threadId: bot.activeTaskId, value: "not-a-real-password" })).status).toBeLessThan(300);
    // Answered, the same record runs the bot again with the answer, and the goal goes on from there.
    await expect.poll(() => readHandoffs(dataDir).find((node) => node.id === parked.id)?.status, { timeout: hostTimeout(90_000), interval: 250 }).toBe("completed");
    expect(readHandoffs(dataDir).find((node) => node.id === parked.id)!.executions).toBe(2);
    await expect.poll(() => goals()[0]?.status, { timeout: hostTimeout(90_000), interval: 250 }).toBe("completed");
    expect(Number(readFileSync(join(dir, "turn"), "utf8"))).toBe(turns.length);
  } finally {
    await fixture.close();
  }
}, hostTimeout(300_000));
