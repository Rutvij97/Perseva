// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { editItems, finishGoal, openGoal, pauseGoal, resumeGoal, setWaiting, type Goal, type GoalResult } from "./goal.ts";
import { afterTurn, continuationText, DEFAULT_WALL_CLOCK_MS, goalPart, NO_PROGRESS_TURNS, type TurnFacts } from "./loop.ts";

function ids() {
  let n = 0;
  return () => `i${++n}`;
}
function ok(result: GoalResult): Goal {
  if (!result.ok) throw new Error(result.message);
  return result.goal;
}
const open = (items: string[], maxTurns?: number) =>
  ok(openGoal(undefined, { conversationId: "c", botId: "b", objective: "Apply to roles", doneWhen: "all sent", items, origin: "person", maxTurns }, 0, ids()));

const worked = (extra: Partial<TurnFacts> = {}): TurnFacts => ({ toolCalls: 4, replyDigest: `d${Math.random()}`, itemsChanged: true, continuation: true, ...extra });
const idle = (digest = "same"): TurnFacts => ({ toolCalls: 0, replyDigest: digest, itemsChanged: false, continuation: true });

describe("afterTurn", () => {
  it("continues an active goal and names the next open item with the count", () => {
    const goal = open(["one", "two", "three"]);
    const done = ok(editItems(goal, { update: [{ id: goal.items[0]!.id, status: "done" }] }, 1));
    const step = afterTurn(done, worked(), 10);
    expect(step.action).toBe("continue");
    if (step.action === "continue") {
      expect(step.text).toBe("Goal continues. Done 1 of 3. Next: two. Keep going until every item is done or you have a real blocker.");
      expect(step.goal.turns).toBe(1);
    }
  });

  it("a counted goal runs to done with no person message: one continuation per item, then finish", () => {
    let goal = open(Array.from({ length: 25 }, (_, i) => `application ${i + 1}`));
    let continuations = 0;
    for (;;) {
      const next = goal.items.find((item) => item.status === "open");
      if (!next) break;
      goal = ok(editItems(goal, { update: [{ id: next.id, status: "done" }] }, continuations));
      const step = afterTurn(goal, worked(), continuations);
      expect(step.action).toBe("continue");
      goal = step.goal!;
      continuations += 1;
    }
    expect(continuations).toBe(25);
    expect(continuationText(goal)).toContain("Every item is done or cancelled");
    const finished = ok(finishGoal(goal, { outcome: "completed", delivered: true, checked: "whole", evidence: "25 receipts" }, 99));
    expect(afterTurn(finished, worked(), 100)).toMatchObject({ action: "none", why: "finished" });
  });

  it("counts the turns of the goal's whole life across a resume, and the turn that finishes it", () => {
    let goal = open(["a"]);
    goal = afterTurn(goal, worked(), 1).goal!;
    goal = afterTurn(goal, worked(), 2).goal!;
    goal = ok(resumeGoal(ok(pauseGoal(goal, "person", "Paused by the person.", 3)), 4));
    expect(goal).toMatchObject({ turns: 0, turnsEver: 2 });
    goal = afterTurn(goal, worked(), 5).goal!;
    expect(goal).toMatchObject({ turns: 1, turnsEver: 3 });
    const finished = ok(finishGoal(ok(editItems(goal, { update: [{ id: "1", status: "done" }] }, 6)), { outcome: "completed", delivered: true, checked: "whole", evidence: "x" }, 7));
    expect(finished.turnsEver).toBe(4);
  });

  it("prefers the item already being done", () => {
    const goal = open(["one", "two"]);
    const doing = ok(editItems(goal, { update: [{ id: goal.items[1]!.id, status: "doing" }] }, 1));
    expect(continuationText(doing)).toContain("Next: two.");
  });

  it("asks for items when the goal has none", () => {
    expect(continuationText(open([]))).toContain("No items yet");
  });

  it("does nothing without a goal, on a paused goal, or while something is pending", () => {
    expect(afterTurn(undefined, worked(), 1)).toMatchObject({ action: "none", why: "no-goal" });
    const paused = ok(pauseGoal(open(["a"]), "person", "Paused by you.", 1));
    expect(afterTurn(paused, worked(), 2)).toMatchObject({ action: "none", why: "paused" });
    expect(afterTurn(paused, worked(), 2).goal!.turns).toBe(0);
    const waiting = setWaiting(open(["a"]), { kind: "person", ref: "q1" }, 1);
    const step = afterTurn(waiting, worked(), 2);
    expect(step).toMatchObject({ action: "none", why: "waiting" });
    expect(step.goal!.turns).toBe(1);
  });

  it(`pauses after ${NO_PROGRESS_TURNS} continuation turns with no tool call`, () => {
    let goal = open(["a"]);
    for (let i = 1; i < NO_PROGRESS_TURNS; i++) {
      const step = afterTurn(goal, idle(`d${i}`), i);
      expect(step.action).toBe("continue");
      goal = step.goal!;
    }
    expect(afterTurn(goal, idle("last"), 9)).toMatchObject({ action: "pause", reason: "no-progress" });
  });

  it("counts an item the host saw change as progress, even when the engine reported no tool call for it", () => {
    // Not every engine shows its calls to a tool server as steps. The goal's list changing is the fact that matters.
    let goal = open(["a", "b", "c", "d", "e"]);
    const unseen: TurnFacts = { toolCalls: 0, replyDigest: "same", itemsChanged: true, continuation: true };
    for (let turn = 0; turn < 5; turn++) {
      const step = afterTurn(goal, unseen, turn + 1);
      expect(step.action, `turn ${turn}`).toBe("continue");
      expect(step.goal!.idleTurns).toBe(0);
      goal = step.goal!;
    }
  });

  it("the same reply with no item change counts as no progress even with tool calls", () => {
    let goal = open(["a"]);
    const stuck: TurnFacts = { toolCalls: 3, replyDigest: "same", itemsChanged: false, continuation: true };
    goal = afterTurn(goal, stuck, 1).goal!;
    expect(goal.idleTurns).toBe(0);
    goal = afterTurn(goal, stuck, 2).goal!;
    goal = afterTurn(goal, stuck, 3).goal!;
    expect(goal.idleTurns).toBe(2);
    expect(afterTurn(goal, stuck, 4)).toMatchObject({ action: "pause", reason: "no-progress" });
  });

  it("progress resets the idle count, and so does a turn the person started", () => {
    let goal = open(["a"]);
    goal = afterTurn(goal, idle(), 1).goal!;
    goal = afterTurn(goal, idle(), 2).goal!;
    expect(goal.idleTurns).toBe(2);
    expect(afterTurn(goal, worked(), 3).goal!.idleTurns).toBe(0);
    expect(afterTurn(goal, { ...idle(), continuation: false }, 3).goal!.idleTurns).toBe(0);
  });

  it("pauses at the turn budget and at the time budget, each with its reason in words", () => {
    let goal = open(["a"], 3);
    goal = afterTurn(goal, worked(), 1).goal!;
    goal = afterTurn(goal, worked(), 2).goal!;
    const atTurns = afterTurn(goal, worked(), 3);
    expect(atTurns).toMatchObject({ action: "pause", reason: "budget" });
    if (atTurns.action === "pause") expect(atTurns.detail).toContain("3-turn budget");
    const atTime = afterTurn(open(["a"]), worked(), DEFAULT_WALL_CLOCK_MS);
    expect(atTime).toMatchObject({ action: "pause", reason: "budget" });
    expect(afterTurn(open(["a"]), worked(), 1_000, { wallClockMs: 500 })).toMatchObject({ action: "pause", reason: "budget" });
  });
});

describe("goalPart", () => {
  it("is empty with no goal or a finished one", () => {
    expect(goalPart(undefined)).toBe("");
    const goal = open(["a"]);
    const done = ok(finishGoal(ok(editItems(goal, { update: [{ id: goal.items[0]!.id, status: "done" }] }, 1)), { outcome: "completed", delivered: true, checked: "whole", evidence: "x" }, 1));
    expect(goalPart(done)).toBe("");
  });

  it("carries the objective, the count and only what is left, with ids", () => {
    const goal = open(["one", "two", "three"]);
    const next = ok(editItems(goal, { update: [{ id: goal.items[0]!.id, status: "done" }, { id: goal.items[1]!.id, status: "doing" }] }, 1));
    const part = goalPart(next);
    expect(part).toContain("Objective: Apply to roles");
    expect(part).toContain("Progress: 1 of 3 done.");
    expect(part).toContain(`- [doing] two (${goal.items[1]!.id})`);
    expect(part).not.toContain("- one");
  });

  it("with no items yet tells the bot to write the list first, and whose goal it is", () => {
    const own = ok(openGoal(undefined, { conversationId: "c", botId: "b", objective: "Plan the launch", doneWhen: "", items: [], origin: "person" }, 0, ids()));
    expect(goalPart(own)).toContain("The person asked for this as a goal. No items yet: write the task list with goal_items, and say what shows it is done (done_when), before any other work.");
    const bots = ok(openGoal(undefined, { conversationId: "c", botId: "b", objective: "Plan the launch", doneWhen: "launched", items: [], origin: "bot" }, 0, ids()));
    expect(goalPart(bots)).toContain("No items yet: write the task list with goal_items, before any other work.");
    expect(goalPart(bots)).not.toContain("The person asked");
    expect(goalPart(ok(editItems(own, { add: [{ text: "a" }] }, 1)))).not.toContain("No items yet");
  });

  it("says what it is waiting on and why it is paused", () => {
    expect(goalPart(setWaiting(open(["a"]), { kind: "job", ref: "j1" }, 1))).toContain("Waiting on: job.");
    expect(goalPart(ok(pauseGoal(open(["a"]), "budget", "Reached the 60-turn budget", 1)))).toContain("Paused: Reached the 60-turn budget.");
  });

  it("stays under 1,500 characters and 20 lines with 60 long items, and says how many more", () => {
    const part = goalPart(open(Array.from({ length: 60 }, (_, i) => `${"long item text ".repeat(12)}${i}`)));
    expect(part.length).toBeLessThanOrEqual(1_500);
    const itemLines = part.split("\n").filter((line) => line.startsWith("- "));
    expect(itemLines.length).toBeLessThanOrEqual(20);
    expect(part).toMatch(/\+\d+ more; call goal_read\./);
    const shown = itemLines.length;
    expect(part).toContain(`+${60 - shown} more`);
  });
});
