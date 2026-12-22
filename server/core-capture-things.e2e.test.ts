// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { CAPTURE_MARKER, capturePrompt } from "./memory-capture.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const SAID = "For context: Anika Rao is the finance lead at Northwind, our largest client. She reports to Ben Ortiz.";

it("the people and things the person named in passing are kept as files with how they relate; what only the reader said is not", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "perseva-capture-things-"));
  const routes = join(scratch, "routes.json");
  // What a reading of the conversation answers: two things the person did name, one relation they never stated, and
  // one person they never mentioned at all.
  writeFileSync(routes, JSON.stringify({
    [CAPTURE_MARKER]: JSON.stringify({
      facts: [{ text: "Northwind is the person's largest client", kind: "fact", evidence: "Northwind, our largest client", confidence: 0.9 }],
      things: [
        { name: "Northwind", kind: "organisation", evidence: "Northwind, our largest client" },
        { name: "Anika Rao", kind: "person", evidence: "Anika Rao is the finance lead at Northwind", relates: [{ how: "works at", to: "Northwind" }, { how: "reports to", to: "Ben Ortiz" }, { how: "married to", to: "Sam Rao" }] },
        { name: "Priya Shah", kind: "person", evidence: "Priya Shah signs the cheques" },
      ],
    }),
  }));
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TEXT_ROUTES: routes });
  const { url } = fixture.info;
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const { bot } = (await api("POST", "/api/bots", { name: "Ledger" })).body;
    expect((await api("PUT", "/api/config", { memory: { captureQuietMs: 1_000 } })).status).toBe(200);
    await runControlOmb(["send", "--bot", bot.id, "--task", bot.threadId, "--text", SAID, "--url", url]);
    expect(await runControlOmb(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", url])).toMatchObject({ status: "settled" });

    const file = async (path: string) => (await api("GET", `/api/bots/${bot.id}/memory/file?path=${encodeURIComponent(path)}`));
    await expect.poll(async () => (await file("memory/thing-anika-rao.md")).body.text ?? "", { timeout: hostTimeout(30_000) }).toContain("Anika Rao");
    const anika = (await file("memory/thing-anika-rao.md")).body.text as string;
    expect(anika).toContain("- works at [[Northwind]]");
    expect(anika).toContain("- reports to [[Ben Ortiz]]");
    expect(anika, "a relation the person never stated").not.toContain("Sam Rao");
    expect((await file("memory/thing-northwind.md")).body.text).toContain("Northwind");
    expect(String((await file("memory/thing-priya-shah.md")).body.text ?? ""), "a person the reader made up").toBe("");
    expect(JSON.stringify((await api("GET", `/api/bots/${bot.id}/memory`)).body)).not.toMatch(/priya/i);
    // The loose fact is kept as before, beside them.
    await expect.poll(async () => JSON.stringify((await api("GET", `/api/bots/${bot.id}/memory`)).body), { timeout: hostTimeout(20_000) }).toContain("largest client");
  } finally {
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, hostTimeout(180_000));

it("the reading is asked for things only for a bot that keeps them, and is otherwise asked exactly as before", () => {
  const base = { botName: "Ledger", turns: [{ person: SAID, bot: "Noted." }], notebook: "", today: "2026-11-14" };
  const plain = capturePrompt(base);
  const withThings = capturePrompt({ ...base, things: true });
  expect(plain).toContain("Answer with a JSON list and nothing else");
  expect(plain).not.toContain('"things"');
  expect(withThings).toContain('Answer with one JSON object and nothing else: {"facts": [...], "things": [...]}');
  expect(withThings).toContain("Only what the Person stated: never one that a bot, a file or a page named");
  expect(withThings).toContain('"relates": [{"how": "...", "to": "..."}]');
  // Everything before the answer's shape is the same words.
  const upTo = (text: string) => text.slice(0, text.indexOf("Work through the Person's messages"));
  expect(upTo(withThings)).toBe(upTo(plain));
});
