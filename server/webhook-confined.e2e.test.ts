import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-psv.ts";
import type { RoutineRun } from "./routines.ts";

it("runs a confined webhook's work confined, for good, and one switched to the bot's own access as before", async () => {
  // A Claude Code new enough to run a turn without a shell.
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_VERSION: "2.1.312" });
  const { url } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}${path}`, {
      method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5_000),
    });
    const value = await response.json() as any;
    expect(response.ok, `${method} ${path}: ${JSON.stringify(value)}`).toBe(true);
    return value;
  };
  // The record as saved: a client is not sent these two marks.
  const task = async (botId: string, threadId: string) => {
    let found: any;
    await expect.poll(() => {
      found = (JSON.parse(readFileSync(join(fixture.info.dataDir, "bots.json"), "utf8")) as any[]).find((bot) => bot.id === botId)?.tasks.find((one: any) => one.threadId === threadId);
      return Boolean(found?.outside);
    }, { timeout: 5_000, interval: 100 }).toBe(true);
    return found;
  };
  const lines = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).messages as any[];
  const WHY = /^Work from outside came into this conversation/;
  /** Delivers one event and waits for its run; then the person writes in the run's conversation and that turn ends. */
  const deliverThenWrite = async (botId: string, hook: any) => {
    const sent = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: "from a stranger" }), signal: AbortSignal.timeout(5_000) });
    expect(sent.status).toBe(202);
    let run: RoutineRun | undefined;
    await expect.poll(async () => {
      run = ((await api("GET", "/api/routines")).runs as RoutineRun[]).find((one) => one.webhookId === hook.webhook.id);
      if (run?.status === "failed") throw new Error(`the run failed: ${run.error}`);
      return run?.status;
    }, { timeout: 30_000, interval: 150 }).toBe("completed");
    const threadId = run!.threadId!;
    const before = (await lines(threadId)).length;
    await api("POST", `/api/bots/${botId}/messages`, { text: "What came in?", threadId });
    await expect.poll(async () => (await lines(threadId)).filter((line) => line.role === "bot" && line.kind === "text").length > 0 && (await lines(threadId)).length > before + 1
      && !(await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === botId).busy, { timeout: 30_000, interval: 150 }).toBe(true);
    return { run: run!, threadId };
  };
  try {
    const bot = (await api("POST", "/api/bots", { name: "Inbox" })).bot;

    const confined = await api("POST", "/api/webhooks", { name: "Leads", prompt: "Note the lead", botId: bot.id });
    expect(confined.webhook.confined).toBe(true);
    const held = await deliverThenWrite(bot.id, confined);
    expect(held.run.confined).toBe(true);
    expect(await task(bot.id, held.threadId)).toMatchObject({ outside: true, confined: true });
    expect((await lines(held.threadId)).filter((line) => line.kind === "activity" && WHY.test(line.tool?.name ?? ""))).toHaveLength(1);

    const own = await api("POST", "/api/webhooks", { name: "Deploys", prompt: "Note the deploy", botId: bot.id, confined: false });
    expect(own.webhook.confined).toBe(false);
    const free = await deliverThenWrite(bot.id, own);
    expect(free.run).not.toHaveProperty("confined");
    const freeTask = await task(bot.id, free.threadId);
    expect(freeTask.outside).toBe(true);
    expect(freeTask).not.toHaveProperty("confined");
    expect((await lines(free.threadId)).some((line) => WHY.test(line.tool?.name ?? ""))).toBe(false);
  } finally {
    await fixture.close();
  }
}, 120_000);
