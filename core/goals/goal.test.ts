// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import {
  counts, editItems, finishGoal, isFinished, MAX_ITEMS, openGoal, pauseGoal, resumeGoal, setWaiting, stopGoal,
  type Goal, type GoalResult, type OpenInput,
} from "./goal.ts";

function ids() {
  let n = 0;
  return () => `i${++n}`;
}

const input = (items: string[] = ["a", "b", "c"], extra: Partial<OpenInput> = {}): OpenInput => ({
  conversationId: "c1", botId: "b1", objective: "Apply to 25 roles", doneWhen: "25 applications sent", items, origin: "bot", ...extra,
});

const aTurnLater = (goal: Goal): Goal => ({ ...goal, turnsEver: (goal.turnsEver ?? goal.turns) + 1 });

function ok(result: GoalResult): Goal {
  if (!result.ok) throw new Error(`${result.error}: ${result.message}`);
  return result.goal;
}

const opened = (items?: string[]) => ok(openGoal(undefined, input(items), 1_000, ids()));

describe("openGoal", () => {
  it("opens an active goal with one open item per instance", () => {
    const goal = opened(Array.from({ length: 25 }, (_, i) => `application ${i + 1}`));
    expect(goal.status).toBe("active");
    expect(counts(goal)).toEqual({ total: 25, done: 0, open: 25, doing: 0, cancelled: 0 });
    expect(new Set(goal.items.map((item) => item.id)).size).toBe(25);
  });

  it("refuses a second goal while one is running and returns the running one", () => {
    const first = opened();
    const second = openGoal(first, input(), 2_000, ids());
    expect(second).toMatchObject({ ok: false, error: "goal-active", goal: first });
  });

  it("allows a new goal once the old one is finished", () => {
    const first = ok(stopGoal(opened(), 2_000));
    expect(openGoal(first, input(), 3_000, ids()).ok).toBe(true);
  });

  it("refuses an empty objective, an empty item and too many items", () => {
    expect(openGoal(undefined, input([], { objective: "  " }), 1, ids())).toMatchObject({ ok: false, error: "empty-objective" });
    expect(openGoal(undefined, input(["ok", "  "]), 1, ids())).toMatchObject({ ok: false, error: "empty-item" });
    expect(openGoal(undefined, input(Array(MAX_ITEMS + 1).fill("x")), 1, ids())).toMatchObject({ ok: false, error: "too-many-items" });
  });

  it("clips long text and collapses whitespace", () => {
    const goal = ok(openGoal(undefined, input([`  spaced   out  ${"x".repeat(500)}`]), 1, ids()));
    expect(goal.items[0]!.text.length).toBe(200);
    expect(goal.items[0]!.text.startsWith("spaced out x")).toBe(true);
  });
});

describe("editItems", () => {
  it("adds, updates and cancels, and always returns the whole list", () => {
    const goal = opened();
    const [a, b] = goal.items;
    const next = ok(editItems(goal, { add: [{ text: "d" }], update: [{ id: a!.id, status: "done", note: "sent" }], cancel: [b!.id] }, 2_000));
    expect(next.items.map((item) => [item.text, item.status])).toEqual([["a", "done"], ["b", "cancelled"], ["c", "open"], ["d", "open"]]);
    expect(counts(next)).toEqual({ total: 3, done: 1, open: 2, doing: 0, cancelled: 1 });
    expect(next.items[0]!.note).toBe("sent");
    expect(goal.items[0]!.status).toBe("open");
  });

  it("keeps at most one item doing", () => {
    const goal = opened();
    const [a, b] = goal.items;
    const first = ok(editItems(goal, { update: [{ id: a!.id, status: "doing" }] }, 2));
    const second = ok(editItems(first, { update: [{ id: b!.id, status: "doing" }] }, 3));
    expect(second.items.map((item) => item.status)).toEqual(["open", "doing", "open"]);
  });

  it("nests an item under an existing one and refuses an unknown parent", () => {
    const goal = opened();
    const child = ok(editItems(goal, { add: [{ text: "sub", parentId: goal.items[0]!.id }] }, 2));
    expect(child.items.at(-1)).toMatchObject({ text: "sub", parentId: goal.items[0]!.id });
    expect(editItems(goal, { add: [{ text: "sub", parentId: "nope" }] }, 2)).toMatchObject({ ok: false, error: "unknown-parent" });
  });

  it("refuses unknown ids, empty text and edits to a finished goal, changing nothing", () => {
    const goal = opened();
    expect(editItems(goal, { update: [{ id: "nope", status: "done" }] }, 2)).toMatchObject({ ok: false, error: "unknown-item" });
    expect(editItems(goal, { cancel: ["nope"] }, 2)).toMatchObject({ ok: false, error: "unknown-item" });
    expect(editItems(goal, { add: [{ text: " " }] }, 2)).toMatchObject({ ok: false, error: "empty-item" });
    expect(editItems(ok(stopGoal(goal, 2)), { add: [{ text: "x" }] }, 3)).toMatchObject({ ok: false, error: "goal-finished" });
    expect(goal.items).toHaveLength(3);
  });

  it("numbers items 1, 2, 3 within the goal and never reuses a number", () => {
    const goal = opened();
    expect(goal.items.map((item) => item.id)).toEqual(["1", "2", "3"]);
    const cancelled = ok(editItems(goal, { cancel: ["3"] }, 2));
    const added = ok(editItems(cancelled, { add: [{ text: "d" }, { text: "e" }] }, 3));
    expect(added.items.map((item) => item.id)).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("refuses growing past the item cap", () => {
    const goal = opened(Array(MAX_ITEMS).fill("x"));
    expect(editItems(goal, { add: [{ text: "one more" }] }, 2)).toMatchObject({ ok: false, error: "too-many-items" });
  });
});

describe("finishGoal", () => {
  const allDone = (goal: Goal) => ok(editItems(goal, { update: goal.items.map((item) => ({ id: item.id, status: "done" as const })) }, 2));

  it("refuses completed while items are open and lists them", () => {
    const result = finishGoal(opened(), { outcome: "completed", delivered: true, checked: "whole", evidence: "all sent" }, 3);
    expect(result).toMatchObject({ ok: false, error: "open-items" });
    if (!result.ok) expect(result.message).toContain("3 item(s)");
  });

  it("refuses completed without evidence", () => {
    expect(finishGoal(allDone(opened()), { outcome: "completed", delivered: true, checked: "whole", evidence: "  " }, 3)).toMatchObject({ ok: false, error: "missing-evidence" });
  });

  it("completes when every item is done or cancelled, keeping the evidence", () => {
    const goal = opened();
    const mixed = ok(editItems(goal, { update: [{ id: goal.items[0]!.id, status: "done" }, { id: goal.items[1]!.id, status: "done" }], cancel: [goal.items[2]!.id] }, 2));
    const done = ok(finishGoal(mixed, { outcome: "completed", delivered: true, checked: "whole", evidence: "Two sent, receipts in the tracker" }, 3));
    expect(done).toMatchObject({ status: "completed", evidence: "Two sent, receipts in the tracker", finishedAt: 3 });
    expect(isFinished(done)).toBe(true);
  });

  it("a first blocked is answered with a nudge, not accepted", () => {
    const result = finishGoal(opened(), { outcome: "blocked", blocker: "The site needs a phone code" }, 3);
    expect(result.ok && result.goal.status).toBe("active");
    expect(result.ok && result.note).toContain("one other route");
  });

  it("the same blocker reported again is accepted, however it is punctuated", () => {
    const first = ok(finishGoal(opened(), { outcome: "blocked", blocker: "The site needs a phone code." }, 3));
    const second = ok(finishGoal(aTurnLater(first), { outcome: "blocked", blocker: "the site needs a phone code" }, 4));
    expect(second).toMatchObject({ status: "blocked", blocker: "the site needs a phone code" });
  });

  it("the same blocker said twice in one turn is said once: another route has to be tried in between", () => {
    const first = ok(finishGoal(opened(), { outcome: "blocked", blocker: "captcha" }, 3));
    const sameTurn = finishGoal(first, { outcome: "blocked", blocker: "captcha" }, 4);
    expect(sameTurn.ok && sameTurn.goal.status).toBe("active");
    expect(sameTurn.ok && sameTurn.note).toContain("same turn");
    expect(ok(finishGoal(aTurnLater(ok(sameTurn)), { outcome: "blocked", blocker: "captcha" }, 5)).status).toBe("blocked");
  });

  it("refuses completed when nothing was ever marked done, with a list or without one", () => {
    expect(finishGoal(opened([]), { outcome: "completed", delivered: true, checked: "whole", evidence: "trust me" }, 3)).toMatchObject({ ok: false, error: "open-items" });
    const goal = opened(["a"]);
    const cancelled = ok(editItems(goal, { cancel: [goal.items[0]!.id] }, 2));
    expect(finishGoal(cancelled, { outcome: "completed", delivered: true, checked: "whole", evidence: "trust me" }, 3)).toMatchObject({ ok: false, error: "open-items" });
  });

  it("a different blocker starts the nudge again", () => {
    const first = ok(finishGoal(opened(), { outcome: "blocked", blocker: "captcha" }, 3));
    const second = ok(finishGoal(first, { outcome: "blocked", blocker: "site down" }, 4));
    expect(second.status).toBe("active");
    expect(second.pendingBlocker).toBe("site down");
  });

  it("refuses an empty blocker and finishing twice", () => {
    expect(finishGoal(opened(), { outcome: "blocked", blocker: "" }, 3)).toMatchObject({ ok: false, error: "missing-blocker" });
    expect(finishGoal(ok(stopGoal(opened(), 2)), { outcome: "completed", delivered: true, checked: "whole", evidence: "x" }, 3)).toMatchObject({ ok: false, error: "goal-finished" });
  });
});

describe("pause, resume, stop, waiting", () => {
  it("resume clears the pause and grants a fresh budget", () => {
    const goal = { ...opened(), turns: 59, idleTurns: 2 };
    const paused = ok(pauseGoal(goal, "budget", "Reached the 60-turn budget.", 5));
    expect(paused).toMatchObject({ status: "paused", pauseReason: "budget" });
    const resumed = ok(resumeGoal(paused, 9));
    expect(resumed).toMatchObject({ status: "active", turns: 0, idleTurns: 0, budgetStartedAt: 9 });
    expect(resumed.pauseReason).toBeUndefined();
  });

  it("only a paused goal resumes", () => {
    expect(resumeGoal(opened(), 5)).toMatchObject({ ok: false, error: "not-paused" });
  });

  it("resume returns to waiting when something is still pending", () => {
    const waiting = setWaiting(opened(), { kind: "job", ref: "j1" }, 2);
    const resumed = ok(resumeGoal(ok(pauseGoal(waiting, "person", "Paused by you.", 3)), 4));
    expect(resumed.status).toBe("waiting");
  });

  it("waiting is set and cleared by the host, and never changes a finished or paused status", () => {
    const waiting = setWaiting(opened(), { kind: "person", ref: "q1" }, 2);
    expect(waiting).toMatchObject({ status: "waiting", waitingOn: { kind: "person", ref: "q1" } });
    const cleared = setWaiting(waiting, undefined, 3);
    expect(cleared.status).toBe("active");
    expect(cleared.waitingOn).toBeUndefined();
    const paused = ok(pauseGoal(opened(), "person", "Paused by you.", 2));
    expect(setWaiting(paused, { kind: "job", ref: "j" }, 3).status).toBe("paused");
    const stopped = ok(stopGoal(opened(), 2));
    expect(setWaiting(stopped, undefined, 3).status).toBe("stopped");
  });

  it("stop finishes the goal and nothing can change it after", () => {
    const stopped = ok(stopGoal(setWaiting(opened(), { kind: "job", ref: "j" }, 2), 3));
    expect(stopped).toMatchObject({ status: "stopped", finishedAt: 3 });
    expect(stopped.waitingOn).toBeUndefined();
    expect(pauseGoal(stopped, "person", "x", 4)).toMatchObject({ ok: false, error: "goal-finished" });
    expect(stopGoal(stopped, 4)).toMatchObject({ ok: false, error: "goal-finished" });
  });
});

describe("delivered versus done", () => {
  const open = () => { const made = openGoal(undefined, { conversationId: "c", botId: "b", objective: "Pick a payroll provider", doneWhen: "a recommendation with prices", items: ["compare"], origin: "bot" }, 1, () => "g"); if (!made.ok) throw new Error(made.message); const edited = editItems(made.goal, { update: [{ id: "1", status: "done" }] }, 2); if (!edited.ok) throw new Error(edited.message); return edited.goal; };

  it("does not complete a goal until the bot says the person has what they asked for", () => {
    const silent = finishGoal(open(), { outcome: "completed", evidence: "table built" }, 3);
    expect(silent).toMatchObject({ ok: false, error: "missing-delivery" });
    const short = finishGoal(open(), { outcome: "completed", evidence: "table built", delivered: false, checked: "whole" }, 3);
    expect(short).toMatchObject({ ok: false, error: "not-delivered" });
    if (!short.ok) { expect(short.message).toContain("a recommendation with prices"); expect(short.goal?.status).toBe("active"); }
  });

  it("asks how the work was checked, and keeps the answer on the finished goal", () => {
    expect(finishGoal(open(), { outcome: "completed", evidence: "sent", delivered: true }, 3)).toMatchObject({ ok: false, error: "missing-check" });
    for (const checked of ["whole", "parts"] as const) {
      const done = finishGoal(open(), { outcome: "completed", evidence: "sent", delivered: true, checked }, 3);
      expect(done).toMatchObject({ ok: true, goal: { status: "completed", checked, finishedAt: 3 } });
    }
  });

  it("takes unchecked work only the second time it is offered, and says so on the goal", () => {
    const first = finishGoal(open(), { outcome: "completed", evidence: "sent", delivered: true, checked: "none" }, 3);
    expect(first).toMatchObject({ ok: true, goal: { status: "active", askedToCheck: true } });
    if (!first.ok) throw new Error("unreachable");
    expect(first.note).toContain("you have not checked it");
    const second = finishGoal(first.goal, { outcome: "completed", evidence: "cannot be run from here", delivered: true, checked: "none" }, 4);
    expect(second).toMatchObject({ ok: true, goal: { status: "completed", checked: "none" } });
    if (second.ok) expect(second.goal.askedToCheck).toBeUndefined();
    const afterAsk = finishGoal(first.goal, { outcome: "completed", evidence: "ran it as the person would", delivered: true, checked: "whole" }, 4);
    expect(afterAsk).toMatchObject({ ok: true, goal: { status: "completed", checked: "whole" } });
  });

  it("checks open items and evidence before it asks about delivery", () => {
    const made = openGoal(undefined, { conversationId: "c", botId: "b", objective: "x", doneWhen: "y", items: ["one"], origin: "bot" }, 1, () => "g");
    if (!made.ok) throw new Error(made.message);
    expect(finishGoal(made.goal, { outcome: "completed", evidence: "e", delivered: true, checked: "whole" }, 2)).toMatchObject({ ok: false, error: "open-items" });
    expect(finishGoal(open(), { outcome: "completed", evidence: " ", delivered: true, checked: "whole" }, 2)).toMatchObject({ ok: false, error: "missing-evidence" });
  });
});
