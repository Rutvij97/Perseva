// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";

const agents = (name: string, input: Record<string, unknown>) => ({ name, server: "agents", input });

function scriptTurns(turns: unknown[][]): string {
  const dir = mkdtempSync(join(tmpdir(), "perseva-room-turns-"));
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
  const control = (args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>;
  const goals = (): any[] => {
    try { return JSON.parse(readFileSync(join(dataDir, "core", "goals.json"), "utf8")).goals; } catch { return []; }
  };
  const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=200`)).body.messages as any[];
  const systemPrompt = () => JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).systemPrompt as string;
  return { fixture, api, control, goals, messages, systemPrompt, dataDir };
}

it("a bot in a group chat works on the harness: its goal runs to done there by itself, and what it keeps is its own, not the other bot's", async () => {
  const dir = scriptTurns([
    [
      agents("note", { kind: "decision", text: "Beds run north to south" }),
      agents("goal_open", { objective: "Plan the garden", done_when: "both beds planned", items: ["the north bed", "the south bed"] }),
    ],
    [agents("goal_items", { update: [{ id: "1", status: "done" }] })],
    [agents("goal_items", { update: [{ id: "2", status: "done" }] })],
    [agents("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "Both beds are in plan.md" })],
  ]);
  const w = await world({ FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  try {
    const { bot: ada } = (await w.api("POST", "/api/bots", { name: "Ada" })).body;
    const { bot: bo } = (await w.api("POST", "/api/bots", { name: "Bo" })).body;
    const { group } = (await w.api("POST", "/api/groups", { name: "Garden room", memberIds: [ada.id, bo.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: ada.id } } })).body;
    const say = async (text: string) => {
      await w.control(["send-channel", "--channel", group.id, "--text", text]);
      expect((await w.control(["wait", "--channel", group.id, "--timeout", "90"])).status).toBe("settled");
    };

    // One message from the person; the three steps after it are the harness's, taken in the room.
    await w.control(["send-channel", "--channel", group.id, "--text", "Plan the garden."]);
    await expect.poll(() => w.goals()[0]?.status, { timeout: 150_000, interval: 250 }).toBe("completed");
    expect(w.goals()).toHaveLength(1);
    expect(w.goals()[0]).toMatchObject({ botId: ada.id, objective: "Plan the garden", evidence: "Both beds are in plan.md" });
    expect(w.goals()[0].items.map((item: any) => item.status)).toEqual(["done", "done"]);
    expect((await w.control(["wait", "--channel", group.id, "--timeout", "90"])).status).toBe("settled");

    // The goal's card is in the room, once, and the room holds no message the person did not write.
    const thread = await w.messages(group.threadId);
    expect(thread.filter((message) => message.kind === "goal.run")).toHaveLength(1);
    expect(thread.filter((message) => message.role === "user" && message.kind === "text").map((message) => message.text)).toEqual(["Plan the garden."]);

    // Ada's next turn in the room is given the harness's rules and what she noted.
    await say("Ada, which way do the beds run?");
    expect(w.systemPrompt()).toContain("# How you work\nThese rules come last and win");
    expect(w.systemPrompt()).toContain("# Goals and tasks");
    expect(w.systemPrompt()).toContain("Beds run north to south");

    // Bo is in the same room, on the harness too, and is given none of what Ada kept.
    await say("@Bo what would you plant?");
    expect(w.systemPrompt()).toContain("# How you work\nThese rules come last and win");
    expect(w.systemPrompt()).not.toContain("Beds run north to south");
    expect(w.systemPrompt()).not.toContain("# Goal\nObjective");
  } finally {
    await w.fixture.close();
  }
}, 420_000);

it("a Goal-mode message in a group chat opens the lead's goal with the person's words; the lead writes the list and finishes it", async () => {
  const dir = scriptTurns([
    [agents("goal_items", { add: [{ text: "draft" }, { text: "send" }], done_when: "sent" })],
    [agents("goal_items", { update: [{ id: "1", status: "done" }, { id: "2", status: "done" }] })],
    [agents("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "Sent at 10:02" })],
  ]);
  const w = await world({ FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  try {
    const { bot: lead } = (await w.api("POST", "/api/bots", { name: "Lead" })).body;
    const { bot: helper } = (await w.api("POST", "/api/bots", { name: "Helper" })).body;
    const { group } = (await w.api("POST", "/api/groups", { name: "Update room", memberIds: [lead.id, helper.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } } })).body;
    const sent = await w.api("POST", `/api/groups/${group.id}/messages`, { text: "Send the weekly update", mode: "goal" });
    expect(sent.status).toBe(202);
    // Opened at once, with their words and no items: the list is the lead's to write.
    expect(w.goals()[0]).toMatchObject({ botId: lead.id, objective: "Send the weekly update", origin: "person", items: [] });

    await expect.poll(() => w.goals()[0]?.status, { timeout: 120_000, interval: 250 }).toBe("completed");
    expect(w.goals()).toHaveLength(1);
    expect(w.goals()[0]).toMatchObject({ doneWhen: "sent", evidence: "Sent at 10:02" });
    expect(w.goals()[0].items.map((item: any) => item.text)).toEqual(["draft", "send"]);
    expect((await w.control(["wait", "--channel", group.id, "--timeout", "90"])).status).toBe("settled");
    const thread = await w.messages(group.threadId);
    const cards = thread.filter((message) => message.kind === "goal.run");
    expect(cards).toHaveLength(1);
    expect(cards[0].goalRun).toMatchObject({ status: "completed", coordinatorBotId: lead.id, coordinatorName: "Lead" });
    expect(thread.filter((message) => message.role === "user" && message.kind === "text").map((message) => message.text)).toEqual(["Send the weekly update"]);
    // Only the lead worked: a goal in a room does not run every member.
    expect(thread.filter((message) => message.role === "bot" && message.kind === "text").every((message) => message.from?.botId === lead.id)).toBe(true);
  } finally {
    await w.fixture.close();
  }
}, 300_000);

it("a routine that runs as a goal in a group chat runs the lead's goal on the harness in a room task of its own, and its run ends as the goal ends", async () => {
  const dir = scriptTurns([
    [agents("goal_items", { add: [{ text: "read the release notes" }, { text: "check the build" }] })],
    [agents("goal_items", { update: [{ id: "1", status: "done" }, { id: "2", status: "done" }] })],
    [agents("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "Release 4.2 reviewed as a team. ROOM-ROUTINE-7741" })],
  ]);
  const w = await world({ FAKE_CLAUDE_TOOL_CALLS_DIR: dir });
  try {
    const { bot: lead } = (await w.api("POST", "/api/bots", { name: "Lead" })).body;
    const { bot: helper } = (await w.api("POST", "/api/bots", { name: "Helper" })).body;
    const { group } = (await w.api("POST", "/api/groups", { name: "Release room", memberIds: [lead.id, helper.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } } })).body;
    const created = await w.api("POST", "/api/routines", { name: "Daily team review", prompt: "Review the release as a team", target: "room-goal", groupId: group.id, botId: lead.id, runOn: "perseva", schedule: { type: "once", at: Date.now() + 3_600_000 }, durationMinutes: 30 });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const started = await w.api("POST", `/api/routines/${created.body.routine.id}/run`);
    expect(started.status).toBe(201);
    const runOf = async () => (await w.api("GET", "/api/routines")).body.runs.find((run: { id: string }) => run.id === started.body.run.id);
    await expect.poll(async () => (await runOf())?.status, { timeout: 150_000, interval: 300 }).toBe("completed");
    const run = await runOf();
    expect(run.output).toBe("Release 4.2 reviewed as a team. ROOM-ROUTINE-7741");
    // The run has a task of its own in the room, apart from the room's main conversation.
    expect(run.threadId).not.toBe(group.threadId);
    const [goal] = w.goals();
    expect(goal).toMatchObject({ status: "completed", origin: "routine", runId: run.id, botId: lead.id, objective: "Review the release as a team" });
    const cards = (await w.messages(run.threadId)).filter((message) => message.kind === "goal.run");
    expect(cards).toHaveLength(1);
    expect(cards[0].goalRun).toMatchObject({ runId: goal.id, status: "completed" });
  } finally {
    await w.fixture.close();
  }
}, 300_000);
