import { describe, expect, it } from "vitest";
import { noticeText } from "./activity-text";
import { serverErrorText } from "./server-error";
import { modelOptionLabel } from "./model-label";
import { localizedCard } from "./widget-text";
import { noticeLine } from "../../server/chat-notices";
import { recoveredText } from "../../server/automation-reports";
import { userError } from "../../server/user-errors";
import { engineFailure, plainFailure } from "../../server/drivers/engine-errors";
import { inboxWhy, inboxNoteWords } from "../../server/host/inbox-words";
import { briefCard } from "../../server/host/brief-cards";
import { exportedGoalWords, restoredGoalWords } from "../../server/team-backup-words";
import type { WidgetPayload } from "../../shared/widget";
const secret = `sk-ant-${"Ab1c".repeat(9)}`;

describe("fixed server words", () => {

  it.each(["128", undefined])("codes a tool-count refusal with limit %s, without an English part param", (limit) => {
    const raw = "provider error";
    const failed = engineFailure("Grok", limit ? `maximum ${limit} tools` : raw, { kind: "tool_count" })!;
    expect(failed.text?.key).toBe(limit ? "chat.notice.toolCount" : "chat.notice.toolCountUnknown");
    expect(Object.values(failed.text?.params ?? {}).every((value) => typeof value === "string")).toBe(true);
    expect(failed.message).toContain("so nothing ran.");
  });

  it("preserves tool-count codes on the chat-completions error boundary", () => {
    const raw = "maximum 128 tools";
    expect(plainFailure("Grok", raw)).toEqual(engineFailure("Grok", raw));
    expect(plainFailure("Grok", "technical error")).toEqual({ message: "technical error" });
  });

  it("resolves only declared reference params, and scrubs both params and fallbacks", () => {
    const line = noticeLine("chat.notice.goalRetry", { name: "Scout", why: "chat.notice.part.dispatchFailed" });
    expect(line.text).toBe("Scout's turn did not settle (dispatch failed) — retrying once.");
  });

  it("words recovery on the server in the host's clock", () => {
    const at = Date.UTC(2026, 9, 26, 15, 30);
    expect(recoveredText("Check", at)).toMatch(/^Recovered: Check finished OK at /);
  });

  it("words approval prefixes without translating the title", () => {
    const line = noticeLine("chat.notice.approve", { what: "Send the draft" });
    expect(line.text).toBe("Approve: Send the draft");
  });

  it("words a recursive backup link refusal while keeping its path as redacted string data", () => {
    const body = userError("serverError.backup.recursiveLink", { path: "workspaces/ws/project/loop" });
    expect(body.error).toBe("Cannot back up a symbolic link to the folder that contains it: workspaces/ws/project/loop");
    expect(serverErrorText(body, body.error)).toBe(body.error);
  });

  it.each([
    ["serverError.decider.accountRequired", "Add your Cloudflare account ID with the token."],
    ["serverError.decider.keyRequired", "Save a Cloudflare Workers AI, Jev or OpenRouter key before turning on fast decisions."],
    ["serverError.decider.jevRejected", "Jev rejected this key. Check it at typesafe.ai and paste it again."],
    ["serverError.decider.workersRejected", "Cloudflare rejected this token. Check that it has Workers AI permission and belongs to this account ID."],
    ["serverError.decider.routerRejected", "OpenRouter rejected this key. Check it at openrouter.ai/keys and paste it again."],
    ["serverError.decider.accountId", "A Cloudflare account ID is 32 letters and digits."],
  ] as const)("keeps the HEAD English of the sibling refusal %s in the renderer", (key, headText) => {
    const body = userError(key);
    expect(body.error).toBe(headText);
    expect(serverErrorText(body, body.error)).toBe(headText);
  });

  it("translates only the app-owned agent-default sentinel", () => {
    expect(modelOptionLabel({ id: "agent-default", label: "Agent default" })).toBe("Agent default");
  });
});

describe("inbox reasons on the brief", () => {
  it("preserves English and formats extracted dates and amounts only when rendering pt-BR", () => {
    const picked = inboxWhy({ ask: "to revisar o pedido", deadline: "2026-10-30", amount: 1234.5 });
    expect(picked.why).toBe("Asks you to revisar o pedido, due 2026-10-30, about 1,234.5.");
    expect(picked.whyText?.params).toEqual({ ask: "revisar o pedido", deadline: "2026-10-30", amount: "1,234.5", amountValue: "1234.5" });
    const built = briefCard({ now: Date.UTC(2026, 9, 26), intro: false, needs: [], meetings: null, emails: [{ messageId: "a", threadId: "t", from: "Ana", subject: "Pedido", needsReply: true, ...picked }], routines: [] });
    const payload: WidgetPayload = { v: 1, root: built.card };
    expect(localizedCard(payload, true)).toBe(payload);
  });

  it.each(["due", "askDue", "dueAmount", "askDueAmount", "waiting.due", "waiting.askDue", "waiting.dueAmount", "waiting.askDueAmount"])("formats an ISO deadline for %s without rewriting its params or its English", (shape) => {
    const params = { ask: "confirmar", deadline: "2026-10-30", amount: "1,200", amountValue: "1200" };
    const payload: WidgetPayload = { v: 1, root: { id: "deadline", type: "text", value: "English fallback", i18n: { value: { key: `brief.inbox.${shape}`, params } } } };
    expect(localizedCard(payload, true)).toBe(payload);
  });

  it.each([1, 2, 3, 4, 5, 6, 7])("keeps only string params for reason shape %s", (mask) => {
    const picked = inboxWhy({ ...(mask & 1 ? { ask: "confirmar" } : {}), ...(mask & 2 ? { deadline: "amanhã" } : {}), ...(mask & 4 ? { amount: 1200 } : {}) });
    expect(picked.whyText).toBeDefined();
    expect(Object.values(picked.whyText!.params!).every((value) => typeof value === "string")).toBe(true);
    expect(inboxNoteWords(picked.why, picked.whyText, true)?.key).toMatch(/^brief\.inbox\.waiting\./);
  });

  it("drops stale or truncated metadata and redacts extracted secrets", () => {
    const picked = inboxWhy({ ask: "a".repeat(120), deadline: "b".repeat(180), amount: 1200 });
    expect(picked.why.length).toBeLessThanOrEqual(240);
    expect(picked.whyText).toBeUndefined();
    const safe = inboxWhy({ ask: `check ${secret}` });
    expect(JSON.stringify(safe)).not.toContain(secret);
    expect(inboxNoteWords("changed", safe.whyText, false)).toBeUndefined();
    expect(JSON.stringify(inboxWhy({ ask: `${"x".repeat(110)} ${secret}` }))).not.toContain("sk-ant-");
    expect(JSON.stringify(inboxWhy({ deadline: `${"x".repeat(220)} ${secret}` }))).not.toContain("sk-ant-");
  });
});

describe("exported goal history", () => {
  it.each(["constructor", "__proto__", "serverError.owner.choose", "chat.notice.approve", "chat.notice.exportedGoal.fake"])("drops the non-goal code %s before re-export", (textCode) => {
    expect(restoredGoalWords({ role: "bot", text: "Approve: free text", textCode, textParams: { before: "", content: "free text" } })).toEqual({});
  });

  it("drops incomplete params and strips extra params before preserving goal words", () => {
    const message = { role: "bot", text: "[Goal: completed]Free text", textCode: "chat.notice.exportedGoal.completed" };
    expect(restoredGoalWords({ ...message, textParams: { before: "", content: 123 } })).toEqual({});
    expect(restoredGoalWords({ ...message, textParams: { before: "" } })).toEqual({});
    expect(restoredGoalWords({ ...message, textParams: { before: "", content: "Free text", extra: "chat.notice.approve" } }).textParams)
      .toEqual({ before: "", content: "Free text" });
  });

  it.each([
    ["working"], ["completed"], ["needs-input"], ["blocked"],
    ["limit-reached"], ["paused"], ["stopped"], ["failed"],
  ] as const)("words the %s marker after import without translating the saved content", (status) => {
    const text = `[Goal: ${status}]\nFree text\nModel's words`;
    const goalRun = { runId: "r", goal: "Free text", detail: "Model's words", status, coordinatorBotId: "b", coordinatorName: "Bot", turnCount: 1, maxTurns: 13, startedAt: 1 };
    const words = exportedGoalWords({ role: "bot", goalRun }, text);
    expect(words.text).toBe(text);
    const restored = restoredGoalWords({ id: "m", role: "bot", at: 1, parentId: null, ...words });
    expect(noticeText(restored.textCode, text, restored.textParams)).toBe(text);
  });
});
