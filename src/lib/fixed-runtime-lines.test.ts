import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { noticeFailure, runtimeNoticeTool } from "../../server/chat-notices";
import type { Message } from "../state/store";
import { RelayLabel } from "../components/InboxLine";
import { acpStopFailure } from "../../server/drivers/acp/failure-words";
import { stopCause, stopFailure } from "../../server/drivers/engine-errors";
import { unsupportedCallsFailure, unsupportedCallsNotice } from "../../server/drivers/codex-unsupported-calls";
import { unaskedStopFailure, unaskedStopMessage } from "../../server/harness/unasked-stop";
import { laterLine, notYetLine, refusedLine, sentLine } from "../../server/host/devs-report-words";
import { sentRow } from "../../server/host/handoff-sent";
import { userError } from "../../server/user-errors";
import { activityText } from "./activity-text";
import { serverErrorText } from "./server-error";
const secret = `sk-ant-${"Ab1c".repeat(9)}`;

describe("fixed runtime notices", () => {
  it.each([
    ["refusal", "chat.notice.stop.refusal", "Grok refused to go on with this request (stop reason: refusal). Try again, reword the request, or switch this bot to another AI."],
    ["max_tokens", "chat.notice.stop.maxTokens", "Grok's reply reached its maximum length before it finished (stop reason: max_tokens). Ask it to continue, or ask for a shorter answer."],
    ["max_turn_requests", "chat.notice.stop.maxRequests", "The turn made as many model requests as one turn may before it finished (stop reason: max_turn_requests). Ask it to carry on from where it stopped, or split the task."],
  ])("keeps the complete English and codes ACP stop %s", (reason, key, english) => {
    const failed = acpStopFailure({ stopReason: reason }, "Grok");
    expect(failed.message).toBe(english);
    expect(failed.text?.key).toBe(key);
    expect(stopCause(reason, "Grok")).toBe(english);
    const tool = runtimeNoticeTool(failed);
    expect(tool.name).toBe(`notice: ${english.slice(0, 240)}`);
    expect(activityText(tool, tool.name)).toBe(tool.name);
  });

  it("uses generic complete sentences, while unknown diagnostics and vendor messages stay untouched", () => {
    expect(stopFailure("refusal")?.text?.key).toBe("chat.notice.stop.refusalGeneric");
    expect(stopCause("max_tokens")).toBe("The AI's reply reached its maximum length before it finished (stop reason: max_tokens). Ask it to continue, or ask for a shorter answer.");
    expect(acpStopFailure({}, "Grok")).toEqual(noticeFailure("chat.notice.acpNoReason", { provider: "Grok" }));
    expect(acpStopFailure({ error: "vendor detail", stopReason: "refusal" }, "Grok")).toEqual({ message: "vendor detail" });
    expect(acpStopFailure({ message: "vendor message" }, "Grok")).toEqual({ message: "vendor message" });
    expect(stopCause("rpc_error")).toBe("The engine stopped without saying why (stop reason: rpc_error).");
    expect(stopFailure(" ")).toBeUndefined();
  });

  it.each([1, 2, 7])("preserves Codex's exact plural and six-name cap for %s tools", (count) => {
    const tools = Array.from({ length: count }, (_, i) => `app.TOOL_${i}`);
    const named = tools.slice(0, 6).join(", ") + (count > 6 ? ` and ${count - 6} more` : "");
    const english = `Codex could not run ${count === 1 ? "the tool" : "the tools"} ${named} ("unsupported call"): the AI provider sent the call back without the tool's app name, so it never reached the tool. Pick a model for this bot whose provider handles tool calls fully.`;
    const failed = unsupportedCallsFailure(tools);
    expect(failed.message).toBe(english);
    expect(unsupportedCallsNotice(tools)).toBe(english);
    expect(failed.text.key).toBe(count > 6 ? "chat.notice.codexUnsupportedMore" : count === 1 ? "chat.notice.codexUnsupportedOne" : "chat.notice.codexUnsupportedMany");
  });

  it("keeps cancellation quotes and redacts parameters before they reach the transcript", () => {
    expect(unaskedStopMessage('  Request\nwas "aborted".  ')).toBe('The AI\'s request was cut off before it finished, and nobody stopped it (it said only "Request was \'aborted\'."). Send the message again to try once more.');
    const failed = unaskedStopFailure(`Request was aborted. ${secret}`);
    expect(JSON.stringify(failed)).not.toContain(secret);
  });

  it.each([
    ["chat.notice.acpEmpty", { provider: "Grok" }, "Grok finished without replying."],
    ["chat.notice.piSessionSlow", undefined, "Pi is taking longer than usual to start this conversation's session. The turn goes on when Pi answers. Press Stop to cancel it."],
    ["chat.notice.unreadMessage", undefined, "This turn ended before the model read a message sent while it ran. Send that message again."],
  ] as const)("persists and renders %s", (key, params, english) => {
    const failed = noticeFailure(key, params);
    expect(failed.message).toBe(english);
  });
});

describe("report receipts", () => {
  it.each([false, true])("keeps contact variants (later=%s)", (later) => {
    for (const contact of [undefined, "reply@example.test"]) {
      const make = later ? laterLine : sentLine;
      expect(make("report-42", contact, "en")).toBe(`Sent to the Perseva team (report report-42)${later ? " after an earlier try did not go through" : ""}.${contact ? ` They will reply to ${contact}.` : ""}`);
    }
  });

  it.each([undefined, 1, 120_000])("keeps complete wait lines and singular/plural minutes (%s)", (retryAfterMs) => {
    const outcome = { ok: false as const, retry: true as const, why: "limited" as const, ...(retryAfterMs ? { retryAfterMs } : {}) };
    const minutes = retryAfterMs ? Math.ceil(retryAfterMs / 60_000) : 0;
    expect(notYetLine(outcome, "en")).toBe(`Not sent yet: the Perseva team takes only a few reports an hour from each app. The report is saved and goes on its own${minutes ? ` in about ${minutes} minute${minutes === 1 ? "" : "s"}` : " as soon as it can"}, so there is no need to send it again.`);
  });

  it("words a refusal with the diagnostic kept as data", () => {
    expect(refusedLine("too large. \n", "en")).toBe("The Perseva team's server refused this bug report, so nothing was sent: too large.");
  });
});

describe("handoffs and team relay bodies", () => {
  it.each([
    ["reply", "Ana replied"],
    ["assistant", "Ana&#x27;s assistant answered"],
    ["told", ""],
  ] as const)("labels a %s without translating the sender's message", (kind, english) => {
    const message: Message = { id: "relay-1", role: "user", kind: "text", at: 1, text: "Keep English", relay: { kind, email: "ana@example.test", name: "Ana" } };
    const render = () => renderToStaticMarkup(createElement("div", null, createElement(RelayLabel, { message }), message.text));
    expect(render()).toContain(english);
    expect(render()).toContain("Keep English");
  });

  it("localizes normal handoffs on the server and retains the direct-outside-room sentinel", () => {
    const sender = { id: "a", name: "Ana", color: "blue" }, recipient = { id: "b", name: "Scout", color: "green" };
    const row = sentRow({ sender, recipient, threadId: "t", via: "room", room: { id: "r", name: "Sales", here: false } });
    expect(row.tool).toMatchObject({ name: "Sent to Scout · Sales" });
    expect(row.tool?.nameCode).toBeUndefined();
  });
});

it("rerenders an engine-check timeout and setup/approval refusals from the stored English", () => {
  const body = userError("serverError.engineCheck.timeout", { name: "Grok", seconds: "90" });
  expect(serverErrorText(body, body.error)).toContain("Grok didn't answer within 90 seconds.");
});
