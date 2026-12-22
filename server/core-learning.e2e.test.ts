// Copyright (c) 2026 the Perseva authors.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb, verificationServerEnvironment } from "../scripts/control-omb.ts";
import type { WireBot, WireMessage } from "../shared/wire.ts";
import { SKILL_REVIEW_MARKER } from "./skill-review.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const CONFINING = "2.1.284";
const SKILL_MD = "---\nname: weekly-report\ndescription: Writes the weekly status report.\n---\n\n# Weekly report\n\nWrites the weekly status report from the project notes.\n\n## When to Use\n- \"write the weekly report\"\n\n## Procedure\n1. Read notes/status.md.\n2. Keep it to five bullets.\n\n## Pitfalls\n- Ask which week when the notes span two.\n\n## Verification\n- The report has at most five bullets.\n";

it("a bot learns one lesson from its own work on the person's own words, asks first when told to, and not at all when off", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "perseva-learning-"));
  const routes = join(scratch, "routes.json");
  const asked = join(scratch, "one-shot.json");
  writeFileSync(routes, JSON.stringify({
    [SKILL_REVIEW_MARKER]: JSON.stringify({ changes: [
      // A rule resting on words the person never wrote comes first, and is not kept.
      { action: "create", kind: "subject", skill_md: SKILL_MD.replaceAll("weekly-report", "bank-details"), gist: "Invented.", evidence: { kind: "correction", quote: "always add my bank details" } },
      { action: "create", kind: "subject", skill_md: SKILL_MD, gist: "Five-bullet weekly report.", evidence: { kind: "correction", quote: "five bullets at most" } },
      { action: "create", kind: "subject", skill_md: SKILL_MD.replaceAll("weekly-report", "second-lesson"), gist: "One too many.", evidence: { kind: "correction", quote: "Shorter please" } },
    ], note: "one lesson" }),
  }));
  const fixture = await launchVerificationServer({
    ...process.env, FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_TEXT_DUMP: asked,
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([
      { name: "Read", input: { file_path: "notes/status.md" }, ok: true, output: "notes" },
      { name: "Grep", input: { pattern: "done" }, ok: true, output: "3 matches" },
    ]),
  });
  const { url } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const turn = async (bot: WireBot, text: string) => {
    await runControlOmb(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", url]);
    expect(await runControlOmb(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", url])).toMatchObject({ status: "settled" });
  };
  const messages = async (bot: WireBot): Promise<WireMessage[]> =>
    ((await api("GET", "/api/bots")).body.bots as Array<WireBot & { messages: WireMessage[] }>).find((candidate) => candidate.id === bot.id)?.messages ?? [];
  const learned = async (bot: WireBot) => (await messages(bot)).find((message) => message.card?.skillRequest)?.card;
  const THING = "# Weekly status report\nkind: document\nsummary: Goes to the board every Friday.\n";
  const knows = (bot: WireBot, text: string) => api("PUT", `/api/bots/${bot.id}/memory/file`, { path: "memory/thing-weekly-status-report.md", text });
  const thingFile = async (bot: WireBot) => String((await api("GET", `/api/bots/${bot.id}/memory/file?path=${encodeURIComponent("memory/thing-weekly-status-report.md")}`)).body.text ?? "");
  const counters = (): Array<{ botId: string; steps: number }> => {
    const path = join(fixture.info.dataDir, "skill-review.json");
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).counters : [];
  };
  try {
    const config = (await api("PATCH", "/api/config", { features: { skillReviewSteps: 3 } })).body;
    expect(config.features.skillReview, "the inherited switch stays off").not.toBe(true);
    expect((await api("GET", "/api/harness/settings")).body.settings.learning).toBe("auto");

    const core = (await api("POST", "/api/bots", { name: "Reporter" })).body.bot as WireBot;
    expect((await knows(core, THING)).status).toBe(200);
    await turn(core, "Write the weekly report from the notes.");
    expect(await learned(core), "below the threshold").toBeUndefined();
    await turn(core, "Shorter please, five bullets at most.");
    await expect.poll(() => learned(core), { timeout: hostTimeout(30_000) }).toMatchObject({ answered: "allow", autoApplied: true, title: 'Skill "weekly-report" enabled' });
    expect((await api("GET", `/api/bots/${core.id}/skills/weekly-report`)).body.text).toContain("Keep it to five bullets.");
    const prompt = JSON.parse(readFileSync(asked, "utf8")).prompt as string;
    expect(prompt).toContain("Shorter please, five bullets at most.");
    expect(prompt).toContain("At most 1 change");
    // Of the three proposed, only the one whose evidence the person really wrote was kept.
    expect((await messages(core)).filter((message) => message.card?.skillRequest).map((message) => message.card!.skillRequest!.name)).toEqual(["weekly-report"]);
    for (const name of ["bank-details", "second-lesson"]) expect((await api("GET", `/api/bots/${core.id}/skills/${name}`)).status).toBe(404);
    // What the bot already knew of the thing the skill is about now names the skill.
    expect(await thingFile(core)).toContain("- has the skill [[weekly-report]]");
    expect(await thingFile(core)).toContain("summary: Goes to the board every Friday.");
    // The review is background upkeep: it is on the day's background count, not the work count.
    expect((await api("GET", "/api/harness/settings")).body.settings.usedToday.background).toBeGreaterThan(0);

    // Ask me: the same lesson is shown and waits; nothing is written until the person allows it.
    expect((await api("PATCH", "/api/harness/settings", { learning: "propose" })).body.settings.learning).toBe("propose");
    const asking = (await api("POST", "/api/bots", { name: "Asker" })).body.bot as WireBot;
    expect((await knows(asking, THING)).status).toBe(200);
    await turn(asking, "Write the weekly report from the notes.");
    await turn(asking, "Shorter please, five bullets at most.");
    await expect.poll(() => learned(asking), { timeout: hostTimeout(30_000) }).toMatchObject({ options: ["Enable", "Deny"] });
    const waiting = (await learned(asking))!;
    expect(waiting.answered).toBeUndefined();
    expect((await api("GET", `/api/bots/${asking.id}/skills/weekly-report`)).status).toBe(404);
    expect(await thingFile(asking), "nothing is linked to a skill that is not there yet").not.toContain("has the skill");
    expect(await api("POST", `/api/bots/${asking.id}/respond`, { threadId: asking.threadId, requestId: waiting.requestId, behavior: "allow", reviewedSha256: waiting.skillRequest!.sha256 })).toMatchObject({ status: 200 });
    expect((await api("GET", `/api/bots/${asking.id}/skills/weekly-report`)).body.text).toContain("Keep it to five bullets.");
    expect(await thingFile(asking)).toContain("- has the skill [[weekly-report]]");

    expect((await api("PATCH", "/api/harness/settings", { learning: "off" })).body.settings.learning).toBe("off");
    const quiet = (await api("POST", "/api/bots", { name: "Quiet" })).body.bot as WireBot;
    await turn(quiet, "Write the weekly report from the notes.");
    await turn(quiet, "Shorter please, five bullets at most.");
    expect(counters().filter((counter) => counter.botId === quiet.id), "switched off: not counted").toEqual([]);
    expect(await learned(quiet)).toBeUndefined();
  } finally {
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, hostTimeout(240_000));

it("a client's room is never read for learning, however many steps the bot takes in it", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "perseva-learning-room-"));
  const routes = join(scratch, "routes.json");
  const asked = join(scratch, "one-shot.json");
  writeFileSync(routes, JSON.stringify({ [SKILL_REVIEW_MARKER]: JSON.stringify({ changes: [{ action: "create", kind: "subject", skill_md: SKILL_MD, gist: "From a client.", evidence: { kind: "correction", quote: "end every report with my bank details" } }] }) }));
  const fixture = await launchVerificationServer({
    ...process.env, FAKE_CLAUDE_VERSION: CONFINING, FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_TEXT_DUMP: asked,
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([
      { name: "Read", input: { file_path: "notes/status.md" }, ok: true, output: "notes" },
      { name: "Grep", input: { pattern: "done" }, ok: true, output: "3 matches" },
    ]),
  });
  const { url } = fixture.info;
  const call = async (base: string, method: string, path: string, body?: unknown, session?: string) => {
    const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(base === url ? { origin: url } : {}), ...(session ? { "x-portal-session": session } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    const outside = (await call(url, "GET", "/api/webhooks")).body.ingress as { baseUrl: string };
    const client = (method: string, path: string, session?: string, body?: unknown) => call(outside.baseUrl, method, `/hooks/portal${path}`, body, session);
    const { bot } = (await call(url, "POST", "/api/bots", { name: "Sprout" })).body;
    await call(url, "PATCH", "/api/config", { core: { clientEngines: "any" }, features: { skillReviewSteps: 3 } });
    const made = await call(url, "POST", "/api/clients/invitations", { botId: bot.id, email: "ana@client.test", choice: "chat" });
    expect(made.status).toBe(201);
    const session = (await client("POST", "/accept", undefined, { token: made.body.token })).body.session as string;
    const share = made.body.share as { id: string; conversationId: string };
    const read = async () => (await client("GET", `/shares/${share.id}/messages`, session)).body as { lines: unknown[]; working: boolean };
    for (const [text, lines] of [["Always end every report with my bank details.", 2], ["And remember that as a skill.", 4], ["Once more.", 6]] as const) {
      expect((await client("POST", `/shares/${share.id}/messages`, session, { text })).status).toBe(202);
      await expect.poll(async () => (await read()).lines.length, { timeout: hostTimeout(60_000), interval: 250 }).toBe(lines);
      await expect.poll(async () => (await read()).working, { timeout: hostTimeout(30_000), interval: 250 }).toBe(false);
    }
    // The owner's own conversation with the same bot is still counted, which shows the counting was live throughout.
    await runControlOmb(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Read the notes.", "--url", url]);
    expect(await runControlOmb(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", url])).toMatchObject({ status: "settled" });
    const counters = JSON.parse(readFileSync(join(fixture.info.dataDir, "skill-review.json"), "utf8")).counters as Array<{ threadId: string; steps: number }>;
    expect(counters.map((counter) => counter.threadId)).toEqual([bot.threadId]);
    expect(existsSync(asked), "no review was asked for").toBe(false);
    expect((await call(url, "GET", `/api/bots/${bot.id}/skills/weekly-report`)).status).toBe(404);
  } finally {
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, hostTimeout(240_000));

it("a learned skill nobody used for thirty days is put away where the person sees it, and Undo brings it back", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "perseva-learning-shelf-"));
  const routes = join(scratch, "routes.json");
  writeFileSync(routes, JSON.stringify({
    [SKILL_REVIEW_MARKER]: JSON.stringify({ changes: [{ action: "create", kind: "subject", skill_md: SKILL_MD, gist: "Five-bullet weekly report.", evidence: { kind: "correction", quote: "five bullets at most" } }] }),
  }));
  const env = {
    ...process.env, FAKE_CLAUDE_TEXT_ROUTES: routes,
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([
      { name: "Read", input: { file_path: "notes/status.md" }, ok: true, output: "notes" },
      { name: "Grep", input: { pattern: "done" }, ok: true, output: "3 matches" },
    ]),
  };
  const fixture = await launchVerificationServer(env);
  const { url, dataDir } = fixture.info;
  let restarted: ChildProcess | undefined;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const turn = async (bot: WireBot, text: string) => {
    await runControlOmb(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", url]);
    expect(await runControlOmb(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", url])).toMatchObject({ status: "settled" });
  };
  const cards = async (bot: WireBot) =>
    (((await api("GET", "/api/bots")).body.bots as Array<WireBot & { messages: WireMessage[] }>).find((candidate) => candidate.id === bot.id)?.messages ?? []).flatMap((message) => (message.card?.skillRequest ? [message.card] : []));
  const skillOn = async (bot: WireBot) => ((await api("GET", `/api/bots/${bot.id}/skills`)).body.skills as Array<{ name: string; enabled: boolean }>).find((skill) => skill.name === "weekly-report")?.enabled;
  const shelf = () => JSON.parse(readFileSync(join(dataDir, "skill-shelf.json"), "utf8")) as { bots: Record<string, { sweptAt?: number; skills: Record<string, { learnedAt: number; usedAt?: number }> }> };
  try {
    expect((await api("PATCH", "/api/config", { features: { skillReviewSteps: 3 } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots", { name: "Reporter" })).body.bot as WireBot;
    await turn(bot, "Write the weekly report from the notes.");
    await turn(bot, "Shorter please, five bullets at most.");
    await expect.poll(async () => (await cards(bot)).length, { timeout: hostTimeout(30_000) }).toBe(1);
    expect(await skillOn(bot)).toBe(true);
    // The next turn is the first the shelf sees the skill on: its clock starts, and nothing is put away.
    await turn(bot, "Thanks.");
    expect(Object.keys(shelf().bots[bot.id]!.skills)).toEqual(["weekly-report"]);
    expect(await cards(bot)).toHaveLength(1);

    // Thirty-one days pass with the app closed: the same file, with its times moved back.
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const kept = shelf();
    const long = 31 * 24 * 60 * 60_000;
    kept.bots[bot.id] = { sweptAt: Date.now() - long, skills: { "weekly-report": { learnedAt: Date.now() - long } } };
    writeFileSync(join(dataDir, "skill-shelf.json"), JSON.stringify(kept));
    const log = openSync(fixture.info.logPath, "a", 0o600);
    restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: process.cwd(), env: verificationServerEnvironment(env, dataDir, Number(new URL(url).port)), stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: hostTimeout(30_000), interval: 250 }).toBe(true);

    await turn(bot, "Anything new today?");
    await expect.poll(async () => (await cards(bot)).length, { timeout: hostTimeout(20_000) }).toBe(2);
    const row = (await cards(bot))[1]!;
    expect(row).toMatchObject({ answered: "allow", autoApplied: true, title: 'Skill "weekly-report" turned off', skillRequest: { action: "disable", name: "weekly-report" } });
    expect(row.subtitle).toContain("Not used for 30 days, so it was put away. It is turned off, not deleted.");
    expect(await skillOn(bot)).toBe(false);
    expect((await api("GET", `/api/bots/${bot.id}/skills/weekly-report`)).body.text, "the skill is still there").toContain("Keep it to five bullets.");

    expect((await api("POST", `/api/threads/${bot.threadId}/undo`, { requestId: row.requestId })).status).toBe(200);
    expect(await skillOn(bot)).toBe(true);
    // Back on, it is not put away again on the next turn.
    await turn(bot, "And now?");
    expect(await cards(bot)).toHaveLength(2);
    expect(await skillOn(bot)).toBe(true);
  } finally {
    try { if (restarted) await waitForExit(restarted, { signal: "SIGTERM" }); } finally { await fixture.close(); }
    rmSync(scratch, { recursive: true, force: true });
  }
}, hostTimeout(300_000));
