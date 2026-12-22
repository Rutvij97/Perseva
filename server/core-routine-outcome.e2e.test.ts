// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-omb.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const agents = (name: string, input: Record<string, unknown>) => ({ name, server: "agents", input });

it("a routine's run on a harness bot says how it ended with a tool, and its line in the chat is written from that, not from the wording of its reply", async () => {
  const dir = mkdtempSync(join(tmpdir(), "perseva-routine-outcome-"));
  // One run each: nothing new, a result, a question, a failure. The scripted reply's own words are the same every time.
  [
    [agents("report_result", { status: "nothing_new", summary: "No new orders since yesterday." })],
    [agents("report_result", { status: "done", summary: "Three new orders came in, all paid. ROUTINE-RESULT-7781", evidence: "orders.csv rows 41 to 43" })],
    [agents("ask_requester", { question: "Order 44 has no address. Hold it or cancel it?", default: "I will hold it until tomorrow.", person_only: true })],
    [agents("report_result", { status: "failed", summary: "The shop's export was not there to read." })],
  ].forEach((calls, index) => writeFileSync(join(dir, `${index + 1}.json`), JSON.stringify(calls)));
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  const { url } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    const { bot } = (await api("POST", "/api/bots", { name: "Shopkeeper" })).body;
    const created = await api("POST", "/api/routines", { name: "Orders check", prompt: "Check the shop for new orders.", target: "bot", botId: bot.id, runOn: "perseva", schedule: { type: "once", at: Date.now() + 3_600_000 } });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const lines = async () => ((await api("GET", `/api/threads/${bot.threadId}/messages?limit=200`)).body.messages as any[]).filter((message) => message.automation && !message.automation.copyOf);
    /** One run of the routine, to its end and to its report being settled either way. */
    const run = async () => {
      const started = await api("POST", `/api/routines/${created.body.routine.id}/run`);
      expect(started.status, JSON.stringify(started.body)).toBe(201);
      const runOf = async () => (await api("GET", "/api/routines")).body.runs.find((one: { id: string }) => one.id === started.body.run.id);
      await expect.poll(async () => (await runOf())?.status, { timeout: hostTimeout(90_000), interval: 300 }).not.toBe("running");
      await expect.poll(async () => (await runOf())?.report?.state, { timeout: hostTimeout(30_000), interval: 300 }).toMatch(/quiet|posted/);
      return runOf();
    };

    // Nothing new: nothing is written in the chat, though the reply's words were not "NOTHING NEW".
    expect((await run()).report.state).toBe("quiet");
    expect(await lines()).toEqual([]);
    // The run was told to say how it ended with the tool, and was not told the set words a reply would be read for.
    const told = JSON.stringify(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).system ?? JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")));
    expect(told).toContain("End the run by calling report_result");
    expect(told).not.toContain("reply with just NOTHING NEW");

    // A result: the line is the summary and what shows it.
    expect((await run()).report.state).toBe("posted");
    const [result] = await lines();
    expect(result.text).toBe("Three new orders came in, all paid. ROUTINE-RESULT-7781\n\norders.csv rows 41 to 43");
    expect(result.automation).not.toHaveProperty("needsYou");
    expect(result.automation).not.toHaveProperty("failed");

    // A question: it is marked as waiting on the person, with what the bot will do otherwise.
    await run();
    const asked = (await lines())[1];
    expect(asked.text).toBe("Order 44 has no address. Hold it or cancel it?\n\nIf nobody says otherwise: I will hold it until tomorrow.");
    expect(asked.automation.needsYou).toBe(true);

    // A failure the bot stated itself is marked as one.
    await run();
    const failed = (await lines())[2];
    expect(failed.text).toBe("The shop's export was not there to read.");
    expect(failed.automation.failed).toBe(true);
    expect(await lines()).toHaveLength(3);
  } finally {
    await fixture.close();
  }
}, hostTimeout(300_000));
