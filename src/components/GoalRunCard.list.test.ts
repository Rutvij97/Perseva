// Copyright (c) 2026 the Perseva authors.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { GoalRunList, GroupGoalRunCardData } from "../../shared/group-goal-run";
import type { Message } from "@/state/store";
import { GoalRunCard } from "./GoalRunCard";

function message(status: GroupGoalRunCardData["status"], list: Partial<GoalRunList> = {}): Message {
  const items = list.items ?? [
    { id: "1", text: "Send application one", status: "done" as const, note: "receipt 114" },
    { id: "2", text: "Send application two", status: "doing" as const },
    { id: "3", text: "Send application three", status: "open" as const },
    { id: "4", text: "Old idea", status: "cancelled" as const },
  ];
  return {
    id: "card", role: "bot", kind: "goal.run", at: 1,
    goalRun: {
      runId: "g1", goal: "Apply to three roles", status, coordinatorBotId: "b1", coordinatorName: "Sprout", turnCount: 2, maxTurns: 60, startedAt: 1,
      list: { goalId: "g1", done: 1, total: 3, items, doneWhen: "all three sent", can: { pause: true, resume: false, stop: true }, ...list },
    },
  };
}
const render = (m: Message, onGoal: ((action: string) => void) | undefined = () => {}) =>
  renderToStaticMarkup(createElement(GoalRunCard, { message: m, solo: true, onStop: () => {}, onGoal }));

describe("a goal card with a task list", () => {
  it("shows the count, what done means, every item with its note, and Pause and Stop while working", () => {
    const markup = render(message("working"));
    expect(markup).toContain("1 of 3 done");
    expect(markup).toContain("Done when: all three sent");
    expect(markup).toContain("Send application one");
    expect(markup).toContain("receipt 114");
    expect(markup).toContain("line-through");
    expect(markup).toContain(">Pause<");
    expect(markup).toContain(">Stop<");
    expect(markup).not.toContain(">Resume<");
  });

  it("spins the item being done only while the goal is being worked on", () => {
    expect(render(message("working")).match(/animate-spin/g)).toHaveLength(2);
    expect(render(message("paused", { can: { pause: false, resume: true, stop: true } }))).not.toContain("animate-spin");
  });

  it("offers Resume when paused and nothing once finished", () => {
    const paused = render(message("paused", { can: { pause: false, resume: true, stop: true } }));
    expect(paused).toContain(">Resume<");
    expect(paused).not.toContain(">Pause<");
    const finished = render(message("completed", { can: { pause: false, resume: false, stop: false } }));
    expect(finished).not.toContain("<button");
  });

  it("folds items past eight under one line that says how many", () => {
    const items = Array.from({ length: 25 }, (_, i) => ({ id: String(i + 1), text: `application ${i + 1}`, status: "open" as const }));
    const markup = render(message("working", { items, total: 25, done: 0 }));
    expect(markup).toContain("Show 17 more");
    expect(markup.indexOf("application 8")).toBeLessThan(markup.indexOf("<details"));
    expect(markup.indexOf("application 9")).toBeGreaterThan(markup.indexOf("<details"));
  });

  it("shows no buttons to someone who cannot act, and the old Stop only on a card without a list", () => {
    expect(renderToStaticMarkup(createElement(GoalRunCard, { message: message("working") }))).not.toContain("<button");
    const old = message("working");
    delete old.goalRun!.list;
    const markup = renderToStaticMarkup(createElement(GoalRunCard, { message: old, solo: true, onStop: () => {} }));
    expect(markup.match(/<button/g)).toHaveLength(1);
    expect(markup).not.toContain("of 3 done");
  });
});
