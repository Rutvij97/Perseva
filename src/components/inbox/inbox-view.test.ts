import { describe, expect, it } from "vitest";

import { approvalRow, inboxView, messageRow, questionRow, reportRow, settledRow } from "@/testing/inbox-fixture";
import { askOf, choiceResponse, choicesOf, closeResponse, firstSegment, INBOX_SEGMENTS, quickActions, rowsIn, segmentOf, segmentRows, subjectOf, tabCounts } from "./inbox-view";

describe("the inbox's lines", () => {
  it("splits into three lists: what waits on the person, what bots finished or told them, and what bots are doing", () => {
    const view = inboxView();
    expect(INBOX_SEGMENTS).toEqual(["needs-you", "finished", "at-work"]);
    expect(segmentRows(view, "needs-you").map((row) => row.id)).toEqual([approvalRow.id, questionRow.id]);
    expect(segmentRows(view, "finished").map((row) => row.id)).toEqual([messageRow.id, reportRow.id]);
    expect(segmentRows(view, "at-work"), "At work lists conversations, not lines").toEqual([]);
    expect(segmentRows(inboxView([reportRow, messageRow]), "finished").map((row) => row.id), "newest first").toEqual([messageRow.id, reportRow.id]);
    expect(segmentRows(null, "needs-you")).toEqual([]);
  });

  it("knows the list a line is in, and that a settled line is in none", () => {
    expect([approvalRow, messageRow, reportRow, settledRow].map(segmentOf)).toEqual(["needs-you", "finished", "finished", null]);
  });

  it("opens on the first list that holds anything, what waits on the person before all", () => {
    expect(firstSegment({ "needs-you": 2, finished: 5, "at-work": 1 })).toBe("needs-you");
    expect(firstSegment({ "needs-you": 0, finished: 5, "at-work": 1 })).toBe("finished");
    expect(firstSegment({ "needs-you": 0, finished: 0, "at-work": 1 })).toBe("at-work");
    expect(firstSegment({ "needs-you": 0, finished: 0, "at-work": 0 })).toBe("needs-you");
  });

  it("still knows each line's place, for the chat's card and its counts", () => {
    const view = inboxView();
    expect(rowsIn(view, "needs-you").map((row) => row.id)).toEqual([approvalRow.id, questionRow.id]);
    expect(rowsIn(view, "info").map((row) => row.id)).toEqual([messageRow.id, reportRow.id]);
    expect(rowsIn(view, "done").map((row) => row.id)).toEqual([settledRow.id]);
    expect(tabCounts(view)).toEqual({ "needs-you": 2, info: 2, done: 1 });
    expect(tabCounts(null)).toEqual({ "needs-you": 0, info: 0, done: 0 });
  });

  it("answers only an ask that is still open: news and a settled ask offer no answer", () => {
    expect([approvalRow, questionRow, messageRow, reportRow, settledRow].map(askOf)).toEqual(["approval", "question", null, null, null]);
  });
});

describe("a row's actions", () => {
  it("offers an approval's own answer first, a question's reply and close, news its done, anything else its chat", () => {
    expect(quickActions(approvalRow)).toEqual(["allow", "deny", "reply"]);
    expect(quickActions(questionRow)).toEqual(["reply", "close"]);
    expect(quickActions(messageRow)).toEqual(["done", "open"]);
    expect(quickActions(reportRow)).toEqual(["done", "open"]);
    expect(quickActions(settledRow)).toEqual(["open"]);
  });

  it("names each line's subject plainly, or by the conversation a message came from", () => {
    expect([approvalRow, questionRow, reportRow].map(subjectOf)).toEqual(["Approval", "Question", "Routine report"]);
    expect(subjectOf(messageRow)).toBe("Message");
    expect(subjectOf({ ...messageRow, origin: { botId: "scout", threadId: "scout-main", title: "Launch" } })).toBe("Launch");
  });

  it("taps a question's choice as its answer, in the card's own format, and closes it without one", () => {
    expect(choicesOf(questionRow)).toEqual(["Home", "Pricing"]);
    expect(choiceResponse(questionRow, "Home")).toEqual({ behavior: "answer", message: "Home" });
    const asked = { ...questionRow, card: { ...questionRow.card!, questionRequest: { version: 1 as const, questions: [{ question: "Which page?", options: [{ label: "Home" }, { label: "Pricing" }] }] } } };
    expect(choicesOf(asked)).toEqual(["Home", "Pricing"]);
    expect(choiceResponse(asked, "Pricing").message).toContain("Pricing");
    expect(closeResponse(questionRow)).toMatchObject({ behavior: "answer", dismiss: true });
    expect(closeResponse(approvalRow), "an approval closes as a deny").toMatchObject({ behavior: "deny" });
    expect(choicesOf(approvalRow)).toEqual([]);
  });
});
