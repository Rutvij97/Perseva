// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { projectForClient } from "../../core/access/view.ts";
import { clientSourceLines, PLAIN_MESSAGE_FIELDS, type StoredRow } from "./client-lines.ts";

const row = (patch: Partial<StoredRow> & { id: string }): StoredRow => ({ at: 1, role: "bot", kind: "text", ...patch });
const SHOW_ALL = { can: { view: true, comment: false, chat: true }, showToolActivity: true };
const sent = (rows: StoredRow[]) => projectForClient(clientSourceLines(rows), SHOW_ALL);

describe("the rows of a conversation a client view may read", () => {
  it("keeps a person's message and a bot's reply, as the server stores them", () => {
    const rows = [
      row({ id: "u1", role: "user", text: "Can I get the March report?", parentId: null, requestPending: true, sendId: "s1", via: "api" }),
      row({ id: "b1", text: "Here it is.", parentId: "u1", requestMessageId: "u1", turnId: "t1", turnSucceeded: true, turnTerminal: true, turnCompletedAt: 5 }),
      row({ id: "u2", role: "user", text: "From the owner, typed in the app." }),
    ];
    expect(sent(rows)).toEqual([
      { id: "u1", at: 1, from: "you", text: "Can I get the March report?" },
      { id: "b1", at: 1, from: "assistant", text: "Here it is." },
      { id: "u2", at: 1, from: "team", text: "From the owner, typed in the app." },
    ]);
  });

  it("drops every text row the app keeps for its own people, each marked by a field of its own", () => {
    const internal: Record<string, unknown> = {
      from: { botId: "b2", name: "Moss", color: "#000" }, comm: { groupId: "g", withBotId: "b2", withName: "Moss", withColor: "#000" }, peerAsk: { botId: "b2", name: "Moss" }, peerPost: {},
      relay: { kind: "told", email: "teammate@team.test", name: "Teammate" }, relayed: true, compaction: { summary: "older messages" }, engineCompaction: true, aside: true, queued: true,
      automation: { kind: "routine" }, inbox: { id: "i" }, serverCard: true, webhookPost: true, threadRef: { botId: "b", threadId: "t", title: "x" }, sentDirectly: { name: "Sam" },
      setupChoices: ["a"], setupOffer: true, digest: { tools: [] }, routedBy: { provider: "jev", probability: 1 }, card: {}, widget: {}, dataResult: {}, aFieldAddedNextYear: 1,
    };
    for (const [field, value] of Object.entries(internal)) {
      expect(PLAIN_MESSAGE_FIELDS.has(field), field).toBe(false);
      expect(sent([row({ id: "x", text: "INTERNAL words", [field]: value })]), field).toEqual([]);
    }
    expect(sent([row({ id: "x", text: "plain", aFieldAddedNextYear: undefined })])).toHaveLength(1);
  });

  it("shows a tool only when a provider reported the call and the name is a tool's name, never a notice written in its place", () => {
    const rows = [
      row({ id: "a1", kind: "activity", tool: { name: "Bash", itemId: "tu-1", input: "{\"command\":\"cat /Users/owner/secret\"}", output: "…", summary: "cat /Users/owner/secret" } }),
      row({ id: "a2", kind: "activity", tool: { name: "mcp__agents__note", itemId: "tu-2" } }),
      row({ id: "n1", kind: "activity", tool: { name: "Moss could not be reached: connection refused at 10.0.0.4", ok: false } }),
      row({ id: "n2", kind: "activity", tool: { name: "The answer was passed to Moss.", ok: true } }),
      row({ id: "n3", kind: "activity", tool: { name: "A sentence with an item id", itemId: "tu-3" } }),
      row({ id: "n4", kind: "activity", tool: { name: "Bash" } }),
    ];
    const out = sent(rows);
    expect(out).toEqual([{ id: "a1", at: 1, from: "assistant", activity: "Bash" }, { id: "a2", at: 1, from: "assistant", activity: "mcp__agents__note" }]);
    expect(JSON.stringify(out)).not.toMatch(/secret|refused|Moss/);
  });

  it("turns a failed turn into one bare notice, whatever rows the failure left behind", () => {
    const rows = [
      row({ id: "u1", role: "user", text: "Run ls", via: "api" }),
      row({ id: "e1", kind: "activity", turnSucceeded: false, tool: { name: "error: This engine is too old to run this turn without a shell.", ok: false } }),
      row({ id: "d1", kind: "digest", turnSucceeded: false, text: "[digest] tools: none", digest: {} }),
      row({ id: "u2", role: "user", text: "Hello again", via: "api" }),
      row({ id: "e2", kind: "text", turnSucceeded: false, text: "partial reply before the crash at /Users/owner/app" }),
    ];
    expect(sent(rows)).toEqual([
      { id: "u1", at: 1, from: "you", text: "Run ls" },
      { id: "e1", at: 1, from: "assistant", notice: "no-answer" },
      { id: "u2", at: 1, from: "you", text: "Hello again" },
      { id: "e2", at: 1, from: "assistant", notice: "no-answer" },
    ]);
  });

  it("redacts what looks like a secret in a message and in a goal's own words", () => {
    const key = "sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const out = sent([
      row({ id: "b1", text: `The key is ${key}` }),
      row({ id: "g1", kind: "goal.run", from: { botId: "b", name: "Sprout", color: "#000" }, text: "Goal", goalRun: { goal: `Rotate ${key}`, status: "working", list: { done: 0, total: 1, items: [{ text: `Replace ${key}`, status: "open" }] } } }),
    ]);
    expect(out).toHaveLength(2);
    expect(JSON.stringify(out)).not.toContain("AAAAAAAAAAAAAAAA");
  });

  it("drops every other kind of row: cards, screens, sign-ins, digests", () => {
    for (const kind of ["options", "screen", "connector", "secret", "signin", "routine.run", "digest", "something.new"]) expect(sent([row({ id: "k", kind, text: "caption" })]), kind).toEqual([]);
  });
});
