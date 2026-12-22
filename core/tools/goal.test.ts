// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { kitChars } from "../context/prompt.ts";
import { openGoalStore } from "../goals/store.ts";
import { memoryFs } from "../testing/memory-ports.ts";
import { GOAL_TOOL_NAMES, GOAL_TOOLS, runGoalTool, type GoalToolContext } from "./goal.ts";

function context(): GoalToolContext {
  let n = 0;
  return { store: openGoalStore(memoryFs(), "goals.json"), conversationId: "c1", botId: "b1", now: 1_000, newId: () => `i${++n}` };
}
const open = (ctx: GoalToolContext, items = ["one", "two", "three"]) =>
  runGoalTool("goal_open", { objective: "Apply to roles", done_when: "all sent", items }, ctx);

describe("the goal tools", () => {
  it("are four small definitions that fit a tight kit", () => {
    expect([...GOAL_TOOL_NAMES].sort()).toEqual(["goal_finish", "goal_items", "goal_open", "goal_read"]);
    expect(kitChars(GOAL_TOOLS)).toBeLessThan(2_000);
    for (const tool of GOAL_TOOLS) expect(tool.description.length).toBeLessThan(160);
  });

  it("open saves the goal and returns the whole list with ids", () => {
    const ctx = context();
    const result = open(ctx);
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain("Progress: 0 of 3 done, 3 left.");
    expect(result.text).toContain("- [open] one (1)");
    expect(result.text).toContain("- [open] three (3)");
    expect(ctx.store.current("c1")!.items).toHaveLength(3);
    expect(result.changed!.status).toBe("active");
  });

  it("a second open is refused and shows the running goal", () => {
    const ctx = context();
    open(ctx);
    const again = open(ctx, ["x"]);
    expect(again.isError).toBe(true);
    expect(again.text).toContain("already has a goal");
    expect(again.text).toContain("- [open] one");
    expect(ctx.store.current("c1")!.items).toHaveLength(3);
  });

  it("items are edited by id and the result is the whole list", () => {
    const ctx = context();
    open(ctx);
    const [a, b] = ctx.store.current("c1")!.items;
    const result = runGoalTool("goal_items", { update: [{ id: a!.id, status: "done", note: "receipt 114" }, { id: b!.id, status: "doing" }], add: [{ text: "four" }] }, ctx);
    expect(result.text).toContain("Progress: 1 of 4 done, 3 left.");
    expect(result.text).toContain("- [done] one");
    expect(result.text).toContain("— receipt 114");
    expect(result.text).toContain("- [doing] two");
    expect(ctx.store.current("c1")!.items.map((item) => item.status)).toEqual(["done", "doing", "open", "open"]);
  });

  it("finish completed is refused while items are open, names them, and changes nothing", () => {
    const ctx = context();
    open(ctx);
    const result = runGoalTool("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "done" }, ctx);
    expect(result.isError).toBe(true);
    expect(result.text).toContain("3 item(s) are still open");
    expect(ctx.store.current("c1")!.status).toBe("active");
  });

  it("finish completed with every item done ends the goal with its evidence", () => {
    const ctx = context();
    open(ctx, ["one"]);
    const [a] = ctx.store.current("c1")!.items;
    runGoalTool("goal_items", { update: [{ id: a!.id, status: "done" }] }, ctx);
    const result = runGoalTool("goal_finish", { outcome: "completed", delivered: true, checked: "whole", evidence: "Receipt 114 in the tracker" }, ctx);
    expect(result.changed).toMatchObject({ status: "completed", evidence: "Receipt 114 in the tracker" });
    expect(ctx.store.current("c1")).toBeUndefined();
    expect(open(ctx).isError).toBeUndefined();
  });

  it("blocked is nudged the first time and accepted the second", () => {
    const ctx = context();
    open(ctx);
    const first = runGoalTool("goal_finish", { outcome: "blocked", blocker: "Site asks for a phone code" }, ctx);
    expect(first.text).toContain("Try one other route");
    expect(ctx.store.current("c1")!.status).toBe("active");
    const sameTurn = runGoalTool("goal_finish", { outcome: "blocked", blocker: "Site asks for a phone code" }, ctx);
    expect(sameTurn.text).toContain("same turn");
    expect(ctx.store.current("c1")!.status).toBe("active");
    const held = ctx.store.current("c1")!;
    ctx.store.save({ ...held, turnsEver: (held.turnsEver ?? 0) + 1 });
    const second = runGoalTool("goal_finish", { outcome: "blocked", blocker: "Site asks for a phone code" }, ctx);
    expect(second.changed!.status).toBe("blocked");
  });

  it("read shows the goal, or says there is none", () => {
    const ctx = context();
    expect(runGoalTool("goal_read", {}, ctx).text).toBe("This conversation has no goal.");
    open(ctx);
    expect(runGoalTool("goal_read", {}, ctx).text).toContain("Goal (active): Apply to roles");
  });

  it("refuses malformed input with words that say what to send", () => {
    const ctx = context();
    expect(runGoalTool("goal_open", { objective: "x" }, ctx)).toMatchObject({ isError: true });
    expect(runGoalTool("goal_items", {}, ctx).text).toContain("no goal");
    open(ctx);
    expect(runGoalTool("goal_items", {}, ctx).text).toContain("Nothing to change");
    expect(runGoalTool("goal_items", { update: [{ id: "1", status: "finished" }] }, ctx).text).toContain("status is one of");
    expect(runGoalTool("goal_items", { cancel: "1" }, ctx).text).toContain("cancel is a list");
    expect(runGoalTool("goal_items", { add: [{ nope: 1 }] }, ctx).text).toContain("add is a list");
    expect(runGoalTool("goal_finish", { outcome: "abandoned" }, ctx).text).toContain("completed or blocked");
    expect(runGoalTool("goal_items", "not an object", ctx).isError).toBe(true);
    expect(runGoalTool("goal_teleport", {}, ctx).text).toContain("Unknown goal tool");
  });

  it("sets what done means on a goal that was opened without it, alone or with the list", () => {
    const ctx = context();
    runGoalTool("goal_open", { objective: "Apply to roles", done_when: "", items: [] }, ctx);
    const bare = runGoalTool("goal_items", { done_when: "all three sent" }, ctx);
    expect(bare.isError).toBeUndefined();
    expect(ctx.store.current("c1")!.doneWhen).toBe("all three sent");
    const both = runGoalTool("goal_items", { add: [{ text: "one" }], done_when: "  one   sent " }, ctx);
    expect(both.text).toContain("Done when: one sent");
    expect(runGoalTool("goal_items", { done_when: 3 }, ctx).text).toContain("done_when is one sentence");
    expect(runGoalTool("goal_items", { done_when: "   " }, ctx).text).toContain("Nothing to change");
  });

  it("keeps conversations apart", () => {
    const ctx = context();
    open(ctx);
    const other = { ...ctx, conversationId: "c2" };
    expect(runGoalTool("goal_read", {}, other).text).toBe("This conversation has no goal.");
    expect(open(other, ["x"]).isError).toBeUndefined();
    expect(ctx.store.current("c1")!.items).toHaveLength(3);
  });
});

describe("goal_finish says whether the person has the result", () => {
  it("reads delivered and checked from the call and refuses values it does not know", () => {
    const ctx = context(), store = ctx.store;
    runGoalTool("goal_open", { objective: "Send the report", done_when: "the report is in their inbox", items: ["write", "send"] }, ctx);
    runGoalTool("goal_items", { update: [{ id: "1", status: "done" }, { id: "2", status: "done" }] }, ctx);
    expect(runGoalTool("goal_finish", { outcome: "completed", evidence: "drafted" }, ctx)).toMatchObject({ isError: true });
    expect(runGoalTool("goal_finish", { outcome: "completed", evidence: "drafted", delivered: "yes", checked: "whole" }, ctx)).toMatchObject({ isError: true });
    const part = runGoalTool("goal_finish", { outcome: "completed", evidence: "drafted", delivered: false, checked: "parts" }, ctx);
    expect(part.isError).toBe(true);
    expect(part.text).toContain("the report is in their inbox");
    expect(store.current("c1")?.status).toBe("active");
    const done = runGoalTool("goal_finish", { outcome: "completed", evidence: "sent 09:14, copy in Sent", delivered: true, checked: "whole" }, ctx);
    expect(done.isError).toBeFalsy();
    expect(done.changed).toMatchObject({ status: "completed", checked: "whole" });
  });
});
