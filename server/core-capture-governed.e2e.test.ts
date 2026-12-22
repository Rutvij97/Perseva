// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { ledgerDay } from "./testing/ledger-day.ts";

it("a core bot's capture is counted as background work, and is held with a reason once the day's background budget is used", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "perseva-capture-governed-"));
  const routes = join(scratch, "routes.json");
  writeFileSync(routes, JSON.stringify({
    [CAPTURE_MARKER]: JSON.stringify([{ text: "The person plays the cello on Sundays", kind: "fact", evidence: "I play the cello every Sunday morning", confidence: 0.9 }]),
  }));
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TEXT_ROUTES: routes });
  const { url, dataDir } = fixture.info;
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const { bot } = (await api("POST", "/api/bots", { name: "Cellist" })).body;
    expect((await api("PUT", "/api/config", { memory: { captureQuietMs: 1_000 } })).status).toBe(200);
    const say = async (text: string) => {
      await runControlOmb(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", url]);
      expect(await runControlOmb(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", url])).toMatchObject({ status: "settled" });
    };
    const upkeep = async () => (await api("GET", `/api/bots/${bot.id}/memory/upkeep`)).body as { lastCapture?: { at: number; added: number; note?: string } };
    const ledger = () => {
      try {
        return readFileSync(join(dataDir, "core", "usage", `${ledgerDay()}.ndjson`), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { purpose: string; botId: string; estimated?: boolean; units: number });
      } catch {
        return [];
      }
    };
    const upkeepUse = () => ledger().filter((row) => row.purpose === "memory_upkeep");

    await say("I play the cello every Sunday morning.");
    await expect.poll(async () => (await api("GET", `/api/bots/${bot.id}/memory/file?path=MEMORY.md`)).body.text, { timeout: hostTimeout(30_000) }).toContain("The person plays the cello on Sundays");
    await expect.poll(async () => (await upkeep()).lastCapture?.added, { timeout: hostTimeout(20_000) }).toBe(1);
    const first = (await upkeep()).lastCapture!;
    // The capture's own call, and the tidying of the notebook that follows it: each asked for and counted.
    const counted = upkeepUse();
    expect(counted.length).toBeGreaterThan(0);
    for (const row of counted) expect(row).toMatchObject({ botId: bot.id, estimated: true });
    expect(counted.reduce((sum, row) => sum + row.units, 0)).toBeGreaterThan(0);

    // The day's background budget is now behind what was used: the next capture is not made.
    expect((await api("PATCH", "/api/harness/settings", { backgroundUnitsPerDay: 1 })).status).toBe(200);
    await say("And I teach the viola on Mondays.");
    await expect.poll(async () => (await upkeep()).lastCapture?.at ?? 0, { timeout: hostTimeout(30_000) }).toBeGreaterThan(first.at);
    expect((await upkeep()).lastCapture).toMatchObject({ added: 0, note: "The daily background budget is reached." });
    expect(upkeepUse()).toHaveLength(counted.length);

    // The person's own turn was answered all the same: only work nobody waits for is held.
    const replies = ((await api("GET", `/api/threads/${bot.threadId}/messages?limit=50`)).body.messages as any[]).filter((message) => message.role === "bot" && message.kind === "text");
    expect(replies.length).toBeGreaterThanOrEqual(2);
  } finally {
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, hostTimeout(180_000));
