// Copyright (c) 2026 the Perseva authors.
// A bot on the harness has its history kept by its engine, so nothing here can trim it. What keeps a long
// conversation small is the summary written while it sits idle and its cache is still warm: this shows that holds for
// a bot on the harness as it does for any other, and that what the harness carries itself rides on after it.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { request } from "../scripts/mcp-server.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const COMPACT_MS = 6_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("a long conversation of a bot on the harness is summarized while idle, and its working memory is still in the turn after", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "perseva-core-warm-summary-"));
  const prompts = join(scratch, "prompts.jsonl");
  const calls = join(scratch, "calls.json");
  writeFileSync(prompts, "");
  const env = {
    ...process.env, FAKE_CLAUDE_VERSION: "2.1.312", FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_PROMPTS: prompts,
    FAKE_CLAUDE_CONTEXT_GROWTH: "110000:20000", FAKE_CLAUDE_CONTEXT_STATE: join(scratch, "context"), FAKE_CLAUDE_AUTOCOMPACT_AT: "162000",
    FAKE_CLAUDE_COMPACT_MS: String(COMPACT_MS), FAKE_CLAUDE_COMPACT_DUMP: join(scratch, "compact.json"), OMB_WARM_SUMMARY_TIME_SCALE: "0.01",
  };
  const session = await launchVerificationServer(env);
  try {
    const url = session.info.url;
    const cli = (...args: string[]) => runControlOmb(args, { env: { PERSEVA_URL: url } }) as Promise<any>;
    const bot = (await cli("new-bot", "--name", "Long worker")).bot;
    const thread = bot.activeTaskId as string;
    await cli("set-model", "--bot", bot.id, "--instance", "claude", "--model", "claude-opus-5-5");
    const send = async (text: string) => {
      const started = performance.now();
      await cli("send", "--bot", bot.id, "--task", thread, "--text", text);
      expect((await cli("wait", "--bot", bot.id, "--task", thread, "--timeout", "60")).status).toBe("settled");
      return Math.round(performance.now() - started);
    };
    const messages = async () => (await request(`/api/threads/${thread}/messages?limit=200`, {}, url) as any).messages as any[];

    writeFileSync(calls, JSON.stringify([{ name: "note", server: "agents", input: { kind: "state", text: "Landing page: title bold, subtitle pending. NOTE-MARK-6120" } }]));
    await send("MSG-1 build the landing page");
    writeFileSync(calls, "[]");
    for (const text of ["MSG-2 make the title bold", "MSG-3 and the subtitle"]) await send(text);
    await sleep(COMPACT_MS + 3_000);

    const dump = existsSync(env.FAKE_CLAUDE_COMPACT_DUMP) ? JSON.parse(readFileSync(env.FAKE_CLAUDE_COMPACT_DUMP, "utf8")) : null;
    expect(dump?.prompt, "the summary was written while the conversation sat idle").toMatch(/^\/compact /);
    expect((await messages()).some((m) => m.kind === "activity" && /summarized this conversation while it was idle/.test(m.tool?.name))).toBe(true);

    const after = await send("MSG-4 what changed?");
    expect(after, "the next turn does not wait for a summary of its own").toBeLessThan(COMPACT_MS / 2);
    const given = readFileSync(session.fixtureDumpPath, "utf8");
    // What the harness keeps itself is not in the engine's history, so no summary can lose it.
    expect(given).toContain("NOTE-MARK-6120");
    expect(given).toContain("# Working memory");
  } finally {
    await session.close();
    await removeTempDir(scratch);
  }
}, 180_000);
