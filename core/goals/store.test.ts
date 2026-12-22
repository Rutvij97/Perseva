// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { memoryFs } from "../testing/memory-ports.ts";
import { openGoal, resumeGoal, setWaiting, stopGoal, type Goal } from "./goal.ts";
import { FINISHED_KEPT, openGoalStore } from "./store.ts";

const PATH = "goals.json";
let n = 0;
const id = () => `g${++n}`;

function goal(conversationId: string, items = ["a"]): Goal {
  const result = openGoal(undefined, { conversationId, botId: "b", objective: "o", doneWhen: "d", items, origin: "bot" }, 1, id);
  if (!result.ok) throw new Error(result.message);
  return result.goal;
}
const finished = (g: Goal, at: number): Goal => {
  const result = stopGoal(g, at);
  if (!result.ok) throw new Error(result.message);
  return result.goal;
};

describe("goal store", () => {
  it("saves and reads back across a restart", () => {
    const fs = memoryFs();
    const store = openGoalStore(fs, PATH);
    const g = goal("c1", ["a", "b"]);
    store.save(g);
    const reopened = openGoalStore(fs, PATH);
    expect(reopened.current("c1")).toEqual(g);
    expect(reopened.get(g.id)).toEqual(g);
    expect(reopened.current("c2")).toBeUndefined();
  });

  it("holds one running goal per conversation", () => {
    const store = openGoalStore(memoryFs(), PATH);
    store.save(goal("c1"));
    expect(() => store.save(goal("c1"))).toThrow("already has goal");
    store.save(goal("c2"));
    expect(store.all()).toHaveLength(2);
  });

  it("a finished goal makes room for the next one and is still readable", () => {
    const store = openGoalStore(memoryFs(), PATH);
    const first = goal("c1");
    store.save(first);
    store.save(finished(first, 5));
    const second = goal("c1");
    store.save(second);
    expect(store.current("c1")!.id).toBe(second.id);
    expect(store.get(first.id)!.status).toBe("stopped");
  });

  it("after a restart every running goal is paused, once, and nothing else is touched", () => {
    const fs = memoryFs();
    const store = openGoalStore(fs, PATH);
    const active = goal("c1");
    const waiting = setWaiting(goal("c2"), { kind: "job", ref: "j" }, 2);
    const done = finished(goal("c3"), 3);
    for (const g of [active, waiting, done]) store.save(g);

    const restarted = openGoalStore(fs, PATH);
    const paused = restarted.pauseForRestart(10);
    expect(paused.map((g) => g.id).sort()).toEqual([active.id, waiting.id].sort());
    expect(restarted.current("c1")).toMatchObject({ status: "paused", pauseReason: "restart" });
    expect(restarted.current("c2")!.waitingOn).toEqual({ kind: "job", ref: "j" });
    expect(restarted.get(done.id)!.status).toBe("stopped");
    expect(restarted.pauseForRestart(11)).toEqual([]);
    expect(openGoalStore(fs, PATH).current("c1")!.status).toBe("paused");
  });

  it("leaves goals running when the owner asked to resume after a restart", () => {
    const fs = memoryFs();
    openGoalStore(fs, PATH).save(goal("c1"));
    const restarted = openGoalStore(fs, PATH);
    expect(restarted.pauseForRestart(10, true)).toEqual([]);
    expect(restarted.current("c1")!.status).toBe("active");
  });

  it("keeps the file bounded: only the newest finished goals stay", () => {
    const store = openGoalStore(memoryFs(), PATH);
    for (let i = 0; i < FINISHED_KEPT + 25; i++) store.save(finished(goal(`c${i}`), i));
    const running = goal("live");
    store.save(running);
    expect(store.all()).toHaveLength(FINISHED_KEPT + 1);
    expect(store.current("live")).toBeDefined();
    const kept = store.all().filter((g) => g.status === "stopped").map((g) => g.finishedAt!);
    expect(Math.min(...kept)).toBe(25);
  });

  it("an unreadable or older-format file starts empty instead of failing", () => {
    const fs = memoryFs();
    fs.files.set(PATH, "{not json");
    expect(openGoalStore(fs, PATH).all()).toEqual([]);
    fs.files.set(PATH, JSON.stringify({ version: 99, goals: [goal("c1")] }));
    expect(openGoalStore(fs, PATH).all()).toEqual([]);
  });

  it("a failed write leaves the store as it was", () => {
    const fs = memoryFs();
    const store = openGoalStore(fs, PATH);
    const g = goal("c1");
    store.save(g);
    fs.failNextWrite();
    expect(() => store.save(finished(g, 9))).toThrow("write failed");
    expect(store.current("c1")!.status).toBe("active");
  });

  it("a goal that was waiting on a question when the app stopped resumes to working: the question died with its turn", () => {
    const fs = memoryFs();
    const store = openGoalStore(fs, "/g.json");
    store.save(setWaiting(goal("c1"), { kind: "person", ref: "q1" }, 2));
    store.save(setWaiting(goal("c2"), { kind: "job", ref: "j1" }, 2));
    const paused = openGoalStore(fs, "/g.json").pauseForRestart(3);
    expect(paused.map((one) => one.waitingOn)).toEqual([undefined, { kind: "job", ref: "j1" }]);
    const resumed = resumeGoal(paused[0]!, 4);
    expect(resumed.ok && resumed.goal.status).toBe("active");
  });

  it("keeps a copy of a goals file it cannot read instead of writing a fresh one over it", () => {
    const fs = memoryFs();
    fs.files.set("/g.json", '{"version":2,"goals":[{"id":"from-a-newer-version"}]}');
    const store = openGoalStore(fs, "/g.json");
    expect(store.all()).toEqual([]);
    store.save(goal("c1"));
    expect(fs.files.get("/g.json.unreadable")).toContain("from-a-newer-version");
  });
});
