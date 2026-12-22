// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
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
  const newBot = async (name: string) => ((await runControlOmb(["new-bot", "--name", name, "--url", url])) as { bot: { id: string; activeTaskId: string } }).bot;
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
    const bot = ((await runControlOmb(["new-bot", "--name", "Solo", "--url", url])) as { bot: { id: string; activeTaskId: string } }).bot;
    const api = async (method: string, path: string, body?: unknown) => (await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json() as Promise<any>;
    writeFileSync(join(dir, "1.json"), JSON.stringify([agents("report_result", { status: "done", summary: "x" })]));
    await runControlOmb(["send", "--bot", bot.id, "--text", "Hello", "--url", url]);
    expect(await runControlOmb(["wait", "--bot", bot.id, "--timeout", "60", "--url", url])).toMatchObject({ status: "settled" });
    const rows = (await api("GET", `/api/threads/${bot.activeTaskId}/messages?limit=100`)).messages as any[];
    const call = rows.find((row) => row.kind === "activity" && JSON.stringify(row.tool ?? {}).includes("report_result"));
    expect(call?.tool?.ok, "the call is refused").toBe(false);
  } finally {
    await fixture.close();
  }
}, hostTimeout(180_000));
