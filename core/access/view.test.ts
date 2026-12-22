// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { CHOICES } from "./access.ts";
import { projectForClient, type HostLine } from "./view.ts";

const LINES: (HostLine & Record<string, unknown>)[] = [
  { id: "m1", at: 1, role: "user", kind: "text", text: "Internal: quote them 4,000", via: undefined, cost: 0.12 },
  { id: "m2", at: 2, role: "user", kind: "text", text: "Can I get the March report?", via: "client" },
  { id: "m3", at: 3, role: "bot", kind: "activity", toolName: "Read report.xlsx", tool: { name: "Read", input: "/Users/owner/secret/report.xlsx", output: "…rows…" } },
  { id: "m4", at: 4, role: "bot", kind: "text", text: "Here is the March summary.", model: "claude-opus-5-5", usage: { input: 9000 } },
  { id: "m5", at: 5, role: "bot", kind: "digest", text: "[digest] tools: Read ×1" },
  { id: "m6", at: 6, role: "bot", kind: "card", text: "Sign in to the bank", card: { requestId: "r1" } },
  { id: "m7", at: 7, role: "bot", kind: "goal.run", text: "Goal in progress", goal: { objective: "Send the report", status: "working", done: 1, total: 2, items: [{ text: "draft", status: "done" }, { text: "send", status: "open" }] } },
  { id: "m8", at: 8, role: "bot", kind: "text", text: "   " },
];
const view = { can: CHOICES.view, showToolActivity: false };

describe("a conversation as its client sees it", () => {
  it("is the plain messages and the goal, each marked as theirs, the assistant's or the team's", () => {
    expect(projectForClient(LINES, view)).toEqual([
      { id: "m1", at: 1, from: "team", text: "Internal: quote them 4,000" },
      { id: "m2", at: 2, from: "you", text: "Can I get the March report?" },
      { id: "m4", at: 4, from: "assistant", text: "Here is the March summary." },
      { id: "m7", at: 7, from: "assistant", goal: { objective: "Send the report", status: "working", done: 1, total: 2, items: [{ text: "draft", status: "done" }, { text: "send", status: "open" }] } },
    ]);
  });

  it("never carries a cost, a model, a tool's input or output, a card or a digest, whatever the lines hold", () => {
    const sent = JSON.stringify(projectForClient(LINES, { can: CHOICES.chat, showToolActivity: true }));
    for (const hidden of ["cost", "model", "usage", "claude-opus", "/Users/owner", "rows", "digest", "requestId", "Sign in to the bank", "input", "output"]) expect(sent, hidden).not.toContain(hidden);
  });

  it("shows tool activity only as the tool's name, and only when the owner allowed it", () => {
    expect(projectForClient(LINES, view).some((line) => "activity" in line)).toBe(false);
    expect(projectForClient(LINES, { can: CHOICES.view, showToolActivity: true })).toContainEqual({ id: "m3", at: 3, from: "assistant", activity: "Read report.xlsx" });
  });

  it("shows a turn that failed as a bare notice, never its error, whether or not tool activity is shown", () => {
    const failed = [{ id: "e1", at: 4, role: "bot" as const, kind: "activity", toolName: "error: This engine is too old to run this turn without a shell.", failed: true }];
    for (const showToolActivity of [false, true]) {
      const sent = projectForClient(failed, { can: CHOICES.view, showToolActivity });
      expect(sent).toEqual([{ id: "e1", at: 4, from: "assistant", notice: "no-answer" }]);
      expect(JSON.stringify(sent)).not.toContain("engine");
    }
    expect(projectForClient([{ id: "e2", at: 5, role: "bot", kind: "text", text: "stack trace at /Users/owner/app", failed: true }], view)).toEqual([{ id: "e2", at: 5, from: "assistant", notice: "no-answer" }]);
    expect(projectForClient([{ id: "e3", at: 6, role: "user", kind: "text", text: "hello", failed: true }], view)).toEqual([]);
  });

  it("is empty for a share that cannot view, and for a revoked one", () => {
    expect(projectForClient(LINES, { can: CHOICES.comment, showToolActivity: true })).toEqual([]);
    expect(projectForClient(LINES, { can: CHOICES.view, showToolActivity: false, revokedAt: 9 })).toEqual([]);
  });

  it("cuts a very long line rather than sending it whole", () => {
    const [line] = projectForClient([{ id: "m", at: 1, role: "bot", kind: "text", text: "x".repeat(50_000) }], view);
    expect("text" in line! && line.text.length).toBe(20_000);
  });
});
