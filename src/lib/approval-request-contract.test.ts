import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RuntimeEvent } from "../../shared/runtime-events";
import { claudeElicitations } from "../../server/drivers/claude-elicitation";
import { readMessage } from "../../server/message-db";
import { runtimeRequestCardFields } from "../../server/request-card";
import { Store } from "../../server/store";
import { ApprovalCard } from "@/components/ApprovalCard";
import { PendingApprovalPanel, pendingApprovals, spokenApprovalPrompt } from "@/components/PendingApproval";
import type { Message } from "@/state/store";
import { approvalDetailText } from "./approval-summary";

vi.mock("../../server/drivers/codex-release", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../server/drivers/codex-release")>(),
  readLatestCodexRelease: async () => "0.156.1",
}));

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;
const selection = () => ({ instanceId: "fixture", model: "fixture-model" });

function claudeRequest(server: string, message: string): RequestOpened {
  const events: RequestOpened[] = [];
  const elicitation = claudeElicitations(async () => true, (event) => {
    if (event.type === "request.opened") events.push({
      eventId: randomUUID(), provider: "claude", threadId: randomUUID(), createdAt: new Date().toISOString(), ...event,
    });
  });
  expect(elicitation.frame({
    type: "control_request", request_id: "confirmation",
    request: { subtype: "elicitation", mcp_server_name: server, message, mode: "form", requested_schema: { properties: {} } },
  })).toBe(true);
  expect(events).toHaveLength(1);
  return events[0]!;
}

function persistedRequest(event: RequestOpened): Message {
  const store = new Store(selection);
  const sent = store.appendMessage(event.threadId, {
    role: "bot", kind: "options",
    card: { title: "Approval needed", ...runtimeRequestCardFields(event, { permission: true, guestDriven: false }) },
  });
  const stored = readMessage(event.threadId, sent.id);
  expect(stored?.card?.subtitle).toBe(sent.card?.subtitle);
  expect(stored?.card?.summaryCode).toBe(event.summaryCode);
  expect(stored?.card?.summaryParams).toEqual(sent.card?.summaryParams);
  return JSON.parse(JSON.stringify(stored));
}

function expectDetails(message: Message, detail: string) {
  expect(approvalDetailText(message.card!)).toBe(detail);
  const [pending] = pendingApprovals([message]);
  expect(pending?.detail).toBe(detail);
  expect(renderToStaticMarkup(createElement(ApprovalCard, { message }))).toContain(detail);
  expect(renderToStaticMarkup(createElement(PendingApprovalPanel, { pending: pending!, count: 1, index: 0 }))).toContain(detail);
  expect(spokenApprovalPrompt(pending!, "Scout")).toContain(detail);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("approval summary from driver event through persisted card to renderer", () => {
  it.each([
    ["github", "", "github asks to continue"],
    ["", "", "An MCP server asks to continue"],
    ["", "External words", "An MCP server: External words"],
    ["github", "External words", "github: External words"],
  ])("renders and speaks Claude's %s / %s without rewriting provider text", (server, words, english) => {
    const event = claudeRequest(server!, words!);
    const message = persistedRequest(event);
    expect(message.card?.subtitle).toBe(english);
    expectDetails(message, english!);
  });

  it("scrubs coded card params at the persistence boundary too", () => {
    const secret = `sk-${"b".repeat(24)}`;
    const event = claudeRequest("", "External words");
    event.summary = `An MCP server: ${secret}`;
    event.summaryParams = { message: secret };
    const message = persistedRequest(event);
    expect(JSON.stringify(message)).not.toContain(secret);
    expect(message.card?.summaryParams?.message).toBe("«redacted 27 chars»");
  });

  it("keeps secrets out of both the stored fallback and its params", () => {
    const secret = `sk-${"a".repeat(24)}`;
    const event = claudeRequest("", secret);
    const message = persistedRequest(event);
    expect(JSON.stringify(message)).not.toContain(secret);
    expect(message.card?.summaryParams?.message).toBe("«redacted 27 chars»");
  });
});
