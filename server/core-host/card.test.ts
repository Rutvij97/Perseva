// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { editItems, finishGoal, openGoal, pauseGoal, setWaiting, stopGoal, type Goal, type GoalResult } from "../../core/goals/goal.ts";
import type { GroupGoalRunCardData } from "../../shared/group-goal-run.ts";
import "../server-line-packs.ts";
import { serverLine } from "../server-lines.ts";
import { cardLine, createGoalCardSink, goalCard as cardIn, type Line } from "./card.ts";

const english: Line = (key, params) => serverLine("en", key, params);
const german: Line = (key, params) => serverLine("de", key, params);
const goalCard = (goal: Goal, botName: string) => cardIn(goal, botName, english);

const ok = (result: GoalResult): Goal => {
  if (!result.ok) throw new Error(result.message);
  return result.goal;
};
let n = 0;
const open = (items = ["one", "two", "three"]) =>
  ok(openGoal(undefined, { conversationId: "t1", botId: "b1", objective: "Apply to roles", doneWhen: "all sent", items, origin: "bot" }, 10, () => `g${++n}`));
const done = (goal: Goal, id: string, note?: string) => ok(editItems(goal, { update: [{ id, status: "done", ...(note ? { note } : {}) }] }, 11));

describe("goalCard", () => {
  it("shows a working goal with its list, the count, the next item and what the person may do", () => {
    const card = goalCard(done(open(), "1", "receipt 114"), "Sprout");
    expect(card).toMatchObject({ status: "working", goal: "Apply to roles", coordinatorName: "Sprout", detail: "Next: two", startedAt: 10 });
    expect(card.list).toMatchObject({ done: 1, total: 3, doneWhen: "all sent", can: { pause: true, resume: false, stop: true } });
    expect(card.list!.items[0]).toEqual({ id: "1", text: "one", status: "done", note: "receipt 114" });
  });

  it("a paused goal says why and offers Resume; a waiting one says what it waits on", () => {
    const paused = goalCard(ok(pauseGoal(open(), "governor", "The daily work budget is reached.", 12)), "Sprout");
    expect(paused).toMatchObject({ status: "paused", detail: "Today's usage budget is reached. Resume tomorrow, or raise the budget.", list: { can: { pause: false, resume: true, stop: true } } });
    expect(goalCard(setWaiting(open(), { kind: "person", ref: "q1" }, 12), "Sprout")).toMatchObject({ status: "needs-input", detail: "Waiting for your answer." });
    expect(goalCard(setWaiting(open(), { kind: "job", ref: "j1" }, 12), "Sprout")).toMatchObject({ status: "working", detail: "Waiting for background work to finish." });
  });

  it("a finished goal offers nothing and keeps its evidence or blocker", () => {
    const completed = goalCard(ok(finishGoal(done(open(["one"]), "1"), { outcome: "completed", delivered: true, checked: "whole", evidence: "Receipt 114 in the tracker" }, 13)), "Sprout");
    expect(completed).toMatchObject({ status: "completed", detail: "Receipt 114 in the tracker", finishedAt: 13, list: { evidence: "Receipt 114 in the tracker", can: { pause: false, resume: false, stop: false } } });
    const first = ok(finishGoal(open(), { outcome: "blocked", blocker: "The site needs a phone code" }, 13));
    expect(goalCard(ok(finishGoal({ ...first, turnsEver: (first.turnsEver ?? 0) + 1 }, { outcome: "blocked", blocker: "The site needs a phone code" }, 14)), "Sprout")).toMatchObject({ status: "blocked", detail: "The site needs a phone code" });
    expect(goalCard(ok(stopGoal(open(), 13)), "Sprout")).toMatchObject({ status: "stopped", detail: "Stopped by you." });
  });

  it("counts the turns of the goal's whole life once it is finished, and the turns of this budget while it runs", () => {
    const run = { ...open(["one"]), turns: 2, turnsEver: 7 };
    expect(goalCard(run, "Sprout").turnCount).toBe(2);
    expect(goalCard(ok(finishGoal(done(run, "1"), { outcome: "completed", delivered: true, checked: "whole", evidence: "x" }, 13)), "Sprout").turnCount).toBe(8);
    const old = { ...open(["one"]), turns: 3 };
    delete old.turnsEver;
    expect(goalCard(ok(stopGoal(old, 13)), "Sprout").turnCount).toBe(3);
  });

  it("never shows a secret the bot wrote into the goal", () => {
    const goal = ok(openGoal(undefined, { conversationId: "t1", botId: "b1", objective: "Use sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA to post", doneWhen: "posted", items: ["post"], origin: "bot" }, 1, () => "g"));
    expect(JSON.stringify(goalCard(goal, "Sprout"))).not.toContain("sk-ant-api03-AAAA");
  });

  it("words every pause for the person, with the number or the engine's own error where there is one", () => {
    const paused = (reason: Parameters<typeof pauseGoal>[1], why?: Parameters<typeof pauseGoal>[4]) => goalCard(ok(pauseGoal(open(), reason, "for the bot", 12, why)), "Sprout").detail;
    expect(paused("person")).toBe("Paused by you.");
    expect(paused("person", { code: "turn-stopped" })).toBe("The turn was stopped. Resume to continue.");
    expect(paused("budget", { code: "turns", turns: 60 })).toBe("Reached the 60-turn budget. Resume to grant another.");
    expect(paused("budget")).toBe("Reached the time budget. Resume to grant another.");
    expect(paused("no-progress", { code: "no-progress", turns: 3 })).toBe("No progress in 3 turns. Resume with more direction.");
    expect(paused("restart")).toBe("The app restarted. Resume to continue.");
    expect(paused("engine", { code: "host-stopped", error: "the same call failed the same way 5 times in a row: fetch" })).toBe("The app stopped this step: the same call failed the same way 5 times in a row: fetch. Resume with more direction.");
    expect(cardIn(ok(pauseGoal(open(), "engine", "for the bot", 12, { code: "host-stopped", error: "x" })), "Sprout", german).detail).toBe("Die App hat diesen Schritt beendet: x. Setze mit genaueren Angaben fort.");
    expect(paused("limit")).toBe("The AI reached its usage limit. Resume when it has reset.");
    expect(paused("governor", { code: "allowance" })).toContain("allowance is used");
    expect(paused("governor", { code: "limit-cooldown" })).toContain("paused for a while");
    expect(paused("engine", { code: "busy" })).toContain("stayed busy");
    expect(paused("engine", { code: "start-failed", error: "provider instance is unavailable" })).toBe("The next step could not start: provider instance is unavailable");
    expect(paused("engine", { code: "step-failed", error: "stream disconnected" })).toBe("The last step failed: stream disconnected");
    expect(paused("engine")).toBe("The last step failed. Resume to try again.");
    const old = { ...ok(pauseGoal(open(), "person", "x", 12)) };
    delete old.pauseWhy;
    expect(goalCard(old, "Sprout").detail).toBe("Paused by you.");
  });

  it("is worded in the language of the conversation's person", () => {
    const paused = cardIn(ok(pauseGoal(open(), "budget", "for the bot", 12, { code: "turns", turns: 60 })), "Sprout", german);
    expect(paused.detail).toBe("Das Budget von 60 Durchgängen ist aufgebraucht. Setze das Ziel fort, um ein weiteres zu gewähren.");
    expect(cardLine(paused, german)).toBe(`Ziel pausiert: Apply to roles · 0/3 · ${paused.detail}`);
  });

  it("reads as one line where cards are not shown", () => {
    expect(cardLine(goalCard(done(open(), "1"), "Sprout"), english)).toBe("Goal in progress: Apply to roles · 1/3 · Next: two");
    expect(cardLine(goalCard(open([]), "Sprout"), english)).toBe("Goal in progress: Apply to roles · 0/0");
  });
});

describe("the goal card in a conversation", () => {
  function conversation() {
    const messages: { id: string; goalRun?: GroupGoalRunCardData; text?: string }[] = [];
    const calls: string[] = [];
    const sink = () => createGoalCardSink({
      language: () => "en",
      bot: (id) => (id === "b1" ? { id, name: "Sprout", color: "#123456" } : null),
      messagesFor: () => messages,
      append: (_threadId, message) => {
        const stored = { id: `m${messages.length + 1}`, ...message };
        messages.push(stored);
        calls.push("append");
        return stored;
      },
      patch: (_threadId, messageId, patch) => {
        Object.assign(messages.find((message) => message.id === messageId)!, patch);
        calls.push("patch");
      },
    });
    return { messages, calls, sink };
  }

  it("is one message per goal: created once, rewritten after, and untouched when nothing changed", () => {
    const { messages, calls, sink } = conversation();
    const cards = sink();
    const goal = open();
    cards.show(goal);
    cards.show(goal);
    cards.show(done(goal, "1"));
    expect(calls).toEqual(["append", "patch"]);
    expect(messages).toHaveLength(1);
    expect(messages[0]!.goalRun!.list!.done).toBe(1);
    expect(messages[0]!.text).toBe("Goal in progress: Apply to roles · 1/3 · Next: two");
  });

  it("finds its card again after a restart instead of posting a second one", () => {
    const { messages, calls, sink } = conversation();
    const goal = open();
    sink().show(goal);
    sink().show(ok(pauseGoal(goal, "restart", "The app restarted. Resume to continue.", 20)));
    expect(calls).toEqual(["append", "patch"]);
    expect(messages[0]!.goalRun).toMatchObject({ status: "paused", detail: "The app restarted. Resume to continue." });
  });

  it("a second goal in the same conversation gets its own card", () => {
    const { messages, sink } = conversation();
    const cards = sink();
    const first = open();
    cards.show(first);
    cards.show(ok(stopGoal(first, 30)));
    cards.show(open(["x"]));
    expect(messages.map((message) => message.goalRun!.status)).toEqual(["stopped", "working"]);
  });

  it("does nothing for a bot that is gone", () => {
    const { calls, sink } = conversation();
    sink().show({ ...open(), botId: "gone" });
    expect(calls).toEqual([]);
  });
});
