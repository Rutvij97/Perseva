// Copyright (c) 2026 the Perseva authors.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb, verificationServerEnvironment } from "../scripts/control-omb.ts";
import { waitForExit } from "./testing/cleanup.ts";

const MISSED = 16;

/** A real server with two AI connections, so a conversation can move to the second and come back to the first. */
async function world() {
  const prompts = join(mkdtempSync(join(tmpdir(), "perseva-replay-")), "prompts.jsonl");
  const env = { ...process.env, FAKE_CLAUDE_PROMPTS: prompts };
  const fixture = await launchVerificationServer(env);
  let server: ChildProcess | undefined;
  // A set-up that fails part way must not leave a server running behind it.
  try {
    const { url, dataDir } = fixture.info;
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const configPath = join(dataDir, "config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances.second = { ...config.instances.claude, displayName: "Second sign-in" };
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
    return {
      api,
      control: (args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>,
      /** What the engine was sent as the turn's message, for the turn whose text holds this. */
      sent: (holds: string): string => {
        const lines = existsSync(prompts) ? readFileSync(prompts, "utf8").trim().split("\n") : [];
        const line = lines.filter((one) => one.includes(holds)).at(-1);
        const content = line ? JSON.parse(line).message?.content : "";
        return typeof content === "string" ? content : JSON.stringify(content ?? "");
      },
      close: async () => { try { await waitForExit(server, { signal: "SIGTERM" }); } finally { await fixture.close(); } },
    };
  } catch (error) {
    try { if (server) await waitForExit(server, { signal: "SIGTERM" }); } finally { await fixture.close(); }
    throw error;
  }
}

it("unseen-replay-complete: a conversation that ran on another connection comes back to a session that is given every message it missed", async () => {
  const w = await world();
  /** One turn on the first connection, sixteen on the second, then back to the first, whose session missed them all. */
  const awayAndBack = async (bot: { id: string; modelSelection: { model: string } }, tag: string) => {
    const say = async (text: string) => {
      await w.control(["send", "--bot", bot.id, "--text", text]);
      await expect.poll(() => w.sent(text), { timeout: 60_000, interval: 100 }).toContain(text);
      expect((await w.control(["wait", "--bot", bot.id, "--timeout", "90"])).state, text).not.toBe("failed");
    };
    await say(`${tag}: hello, are you there?`);
    await w.control(["set-model", "--bot", bot.id, "--instance", "second", "--model", bot.modelSelection.model]);
    for (let n = 1; n <= MISSED; n++) await say(`${tag} note ${n} of ${MISSED}: the figure for week ${n} is ${n * 111}.`);
    await w.control(["set-model", "--bot", bot.id, "--instance", "claude", "--model", bot.modelSelection.model]);
    await say(`${tag}: I am back. What did I send you?`);
    return w.sent(`${tag}: I am back`);
  };
  try {
    const { bots } = (await w.api("GET", "/api/bots")).body as { bots: { id: string; chiefOfStaff?: boolean }[] };
    for (const chief of bots.filter((bot) => bot.chiefOfStaff)) await w.api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: false });
    const core = (await w.api("POST", "/api/bots", { name: "Catchup" })).body.bot;

    const caughtUp = await awayAndBack(core, "CORE");
    expect(caughtUp).toContain("The conversation so far:");
    for (let n = 1; n <= MISSED; n++) expect(caughtUp, `note ${n} is missing`).toContain(`CORE note ${n} of ${MISSED}: the figure for week ${n} is ${n * 111}.`);
    expect(caughtUp).toContain("CORE: hello, are you there?");
    expect(caughtUp).not.toContain("omitted from this context");
    expect(caughtUp).not.toContain("not shown in this turn");
    // In the order they were sent, and each once.
    const at = Array.from({ length: MISSED }, (_unused, index) => caughtUp.indexOf(`CORE note ${index + 1} of`));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (let n = 1; n <= MISSED; n++) expect(caughtUp.split(`CORE note ${n} of ${MISSED}:`)).toHaveLength(2);
  } finally {
    await w.close();
  }
}, 600_000);
