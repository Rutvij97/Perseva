import { afterEach, describe, expect, it, vi } from "vitest";

import { latestProjectThread, projectOfThread, type WorkProject } from "./work-projects";

const project = (id: string, threads: WorkProject["threads"]): WorkProject =>
  ({ id, name: id, description: "", instructions: "", botIds: ["nova", "atlas"], notes: {}, threads, files: [] });

describe("a project's conversations", () => {
  const launch = project("launch", [
    { threadId: "t1", botId: "nova", startedAt: 10 },
    { threadId: "t2", botId: "atlas", startedAt: 20 },
    { threadId: "t3", botId: "nova", startedAt: 30 },
    { threadId: "t4", botId: "nova" },
  ]);

  it("goes back to the newest conversation a bot has there, and to none when it has none", () => {
    expect(latestProjectThread(launch, "nova")).toBe("t3");
    expect(latestProjectThread(launch, "atlas")).toBe("t2");
    expect(latestProjectThread(launch, "forge")).toBeUndefined();
    // Started at the same moment, or with no time kept: the one listed last is the newer.
    expect(latestProjectThread(project("p", [{ threadId: "a", botId: "nova" }, { threadId: "b", botId: "nova" }]), "nova")).toBe("b");
  });

  it("names the project a conversation belongs to, and none for an ordinary one", () => {
    const other = project("client", [{ threadId: "c1", botId: "nova", startedAt: 5 }]);
    expect(projectOfThread([launch, other], "c1")?.id).toBe("client");
    expect(projectOfThread([launch, other], "t2")?.id).toBe("launch");
    expect(projectOfThread([launch, other], "main")).toBeUndefined();
    expect(projectOfThread([launch, other], undefined)).toBeUndefined();
  });
});

describe("reading the list of projects", () => {
  afterEach(() => { vi.doUnmock("@/state/api"); vi.doUnmock("./live-events"); vi.resetModules(); });

  it("lands answers in the order they were asked: a slow old one never puts back what a newer one no longer lists", async () => {
    vi.resetModules();
    const answers: Array<{ resolve: (value: unknown) => void; reject: (cause: unknown) => void }> = [];
    vi.doMock("@/state/api", () => ({ api: () => new Promise((resolve, reject) => { answers.push({ resolve, reject }); }) }));
    vi.doMock("./live-events", () => ({ listenLiveFrames: () => () => {} }));
    const { currentWorkProjects, refreshWorkProjects } = await import("./work-projects");
    const first = refreshWorkProjects(), second = refreshWorkProjects();
    answers[1]!.resolve({ projects: [{ id: "kept" }] });
    await second;
    answers[0]!.resolve({ projects: [{ id: "kept" }, { id: "deleted-since" }] });
    await first;
    expect(currentWorkProjects().projects.map((project) => project.id)).toEqual(["kept"]);
    // A slow old refusal does not hide the list a newer read brought either.
    const third = refreshWorkProjects(), fourth = refreshWorkProjects();
    answers[3]!.resolve({ projects: [{ id: "kept" }] });
    await fourth;
    answers[2]!.reject(Object.assign(new Error("forbidden"), { status: 403 }));
    await third;
    expect(currentWorkProjects()).toMatchObject({ refused: false, error: null });
  });
});
