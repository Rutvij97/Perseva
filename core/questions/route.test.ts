// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import {
  DEFAULT_WAIT_MS, questionResultText, REPEAT_MAX_ADMISSIONS, routeQuestion, waitFor,
  type AssignmentHistory, type DelegatedQuestion,
} from "./route.ts";

const q = (extra: Partial<DelegatedQuestion> = {}): DelegatedQuestion => ({
  assignmentId: "a1", question: "Which salary figure should I enter?", personOnly: false, sensitiveCardRaised: false,
  reply: "result", requester: { waiting: true, mayDecide: true }, personConversationId: "person-chat", ...extra,
});
const fresh: AssignmentHistory = { admittedAt: [0] };

describe("routeQuestion", () => {
  it("goes to the requesting bot when it is waiting and may decide", () => {
    expect(routeQuestion(q(), fresh, 1_000)).toEqual({ to: "requester" });
  });

  it("a one-way notice can never ask back: the question goes to the person", () => {
    expect(routeQuestion(q({ reply: "none" }), fresh, 1_000)).toEqual({ to: "person", conversationId: "person-chat", why: "one-way" });
  });

  it("the loop that ran 95 times: a one-way notice, a question, no default. It is asked once and never answered by nobody", () => {
    const history: AssignmentHistory = { admittedAt: [] };
    const first = routeQuestion(q({ reply: "none", requester: { waiting: false, mayDecide: true } }), history, 0);
    expect(first.to).toBe("person");
    const destinations: string[] = [];
    for (let i = 1; i <= 95; i++) {
      const next = routeQuestion(q({ reply: "none" }), { lastQuestion: q().question, admittedAt: Array.from({ length: i }, (_, k) => k * 4_500) }, i * 4_500);
      destinations.push(next.to);
    }
    expect(new Set(destinations)).toEqual(new Set(["person", "parked"]));
    expect(destinations.slice(REPEAT_MAX_ADMISSIONS).every((to) => to === "parked")).toBe(true);
    expect(destinations).not.toContain("requester");
  });

  it("with no person in the lineage, it is parked with a reason, not answered", () => {
    expect(routeQuestion(q({ reply: "none", personConversationId: undefined }), fresh, 1_000)).toEqual({ to: "parked", reason: "no-person" });
    expect(routeQuestion(q({ personOnly: true, personConversationId: undefined }), fresh, 1_000)).toEqual({ to: "parked", reason: "no-person" });
  });

  it("only the person answers what the bot marks person-only, even when a bot is waiting", () => {
    expect(routeQuestion(q({ personOnly: true }), fresh, 1_000)).toMatchObject({ to: "person", why: "person-only" });
  });

  it("a credential, sign-in or payment card in the turn forces person-only, whatever the bot said", () => {
    expect(routeQuestion(q({ personOnly: false, sensitiveCardRaised: true }), fresh, 1_000)).toMatchObject({ to: "person", why: "person-only" });
  });

  it("goes to the person when the requester is gone or may not decide", () => {
    expect(routeQuestion(q({ requester: { waiting: false, mayDecide: true } }), fresh, 1_000)).toMatchObject({ to: "person", why: "requester-cannot-decide" });
    expect(routeQuestion(q({ requester: { waiting: true, mayDecide: false } }), fresh, 1_000)).toMatchObject({ to: "person", why: "requester-cannot-decide" });
  });

  it("the same question twice in a row stops going to the bot and reaches the person", () => {
    const history: AssignmentHistory = { lastQuestion: "which salary figure should I enter", admittedAt: [0, 30_000] };
    expect(routeQuestion(q(), history, 31_000)).toEqual({ to: "person", conversationId: "person-chat", why: "asked-twice" });
    expect(routeQuestion(q({ personConversationId: undefined }), history, 31_000)).toEqual({ to: "parked", reason: "repeating" });
  });

  it("a different question is routed normally", () => {
    expect(routeQuestion(q({ question: "Which CV should I attach?" }), { lastQuestion: q().question, admittedAt: [0] }, 1_000)).toEqual({ to: "requester" });
  });

  it(`more than ${REPEAT_MAX_ADMISSIONS} admissions inside a minute parks the assignment, whatever else is true`, () => {
    const admittedAt = [0, 5_000, 10_000, 15_000, 20_000, 25_000];
    expect(routeQuestion(q(), { admittedAt }, 26_000)).toEqual({ to: "parked", reason: "repeating" });
    expect(routeQuestion(q(), { admittedAt: admittedAt.slice(1) }, 26_000)).toEqual({ to: "requester" });
    expect(routeQuestion(q(), { admittedAt }, 200_000)).toEqual({ to: "requester" });
  });

  it("never returns anything but the three destinations", () => {
    const seen = new Set<string>();
    for (const reply of ["result", "none"] as const)
      for (const personOnly of [true, false])
        for (const waiting of [true, false])
          for (const mayDecide of [true, false])
            for (const person of ["p", undefined])
              seen.add(routeQuestion(q({ reply, personOnly, requester: { waiting, mayDecide }, personConversationId: person }), fresh, 1).to);
    expect([...seen].sort()).toEqual(["parked", "person", "requester"]);
  });
});

describe("what the bot reads back", () => {
  it("is the answer when there is one", () => {
    expect(questionResultText({ status: "answered", answer: "  Use 18 LPA " })).toBe("Use 18 LPA");
  });

  it("never tells the bot to assume an irreversible choice when nobody answered", () => {
    for (const status of ["skipped", "timed_out", "undelivered"] as const) {
      const text = questionResultText({ status });
      expect(text.toLowerCase()).toContain("leave this item open");
      expect(text.length).toBeGreaterThan(40);
    }
    expect(questionResultText({ status: "undelivered" })).toContain("Do not assume an answer");
    expect(questionResultText({ status: "answered", answer: " " })).toContain("without choosing");
  });
});

describe("waitFor", () => {
  it("defaults to thirty minutes", () => {
    expect(waitFor(undefined, [])).toBe(DEFAULT_WAIT_MS);
    expect(waitFor(0, [])).toBe(DEFAULT_WAIT_MS);
  });

  it("always ends before the engine's shortest limit, with a margin", () => {
    expect(waitFor(undefined, [10 * 60_000, 48 * 60 * 60_000])).toBe(8 * 60_000);
    expect(waitFor(60_000, [10 * 60_000])).toBe(60_000);
    expect(waitFor(undefined, [0, -5])).toBe(DEFAULT_WAIT_MS);
    expect(waitFor(undefined, [500])).toBe(1_000);
  });
});
