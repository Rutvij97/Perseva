import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { json, readBody } from "../harness/http.ts";
import { requiredScope } from "../request-auth.ts";
import { createWorkProjects, WorkProjectError } from "../work-projects.ts";
import { dispatchRoutes } from "./table.ts";
import { createWorkProjectRoutes } from "./work-projects.ts";

const servers: Server[] = [];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function serve() {
  const dataDir = mkdtempSync(join(tmpdir(), "work-project-routes-"));
  dirs.push(dataDir);
  const projects = createWorkProjects({ dataDir });
  const opened: Array<{ botId: string; cwd: string; title?: string }> = [];
  const threads = new Set<string>();
  let told = 0;
  const rooms: Array<{ id: string; name: string; memberIds: string[]; dm?: boolean }> = [];
  const busy = new Set<string>(), discarded: string[] = [];
  const working = new Set<string>(), refused = new Map<string, string>();
  const routes = [createWorkProjectRoutes({
    huddle: {
      blocked: (groupId) => working.has(groupId),
      setMembers: (groupId, memberIds) => {
        if (refused.has(groupId)) throw Object.assign(new Error(refused.get(groupId)), { status: 400 });
        rooms.find((room) => room.id === groupId)!.memberIds = memberIds;
      },
    },
    projects, groups: () => rooms, botExists: (id) => id.startsWith("bot-"), threadExists: (_botId, threadId) => threads.has(threadId), told: () => { told++; },
    threadBusy: (_botId, threadId) => busy.has(threadId), discardConversation: (_botId, threadId) => { discarded.push(threadId); threads.delete(threadId); },
    startConversation: (botId, input) => { const threadId = `thread-${opened.length + 1}`; opened.push({ botId, ...input }); threads.add(threadId); return { threadId }; },
  })];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: { kind: "loopback", scopes: ["admin"] }, json, readBody });
    if (!handled) json(res, 404, { from: "inline routes" });
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(base + path, { method, ...(body === undefined ? {} : { body: body instanceof Uint8Array ? body : JSON.stringify(body), headers: { "content-type": body instanceof Uint8Array ? "application/octet-stream" : "application/json" } }) });
    return { status: response.status, headers: response.headers, body: response.headers.get("content-type")?.includes("json") ? await response.json() as any : await response.text() };
  };
  return { call, projects, opened, threads, busy, discarded, rooms, working, refused, told: () => told };
}

it("is admin-only on every path and method: a chat-only session reads and changes nothing of a project", () => {
  for (const [method, path] of [["GET", "/api/work-projects"], ["POST", "/api/work-projects"], ["GET", "/api/work-projects/abc12345"], ["PATCH", "/api/work-projects/abc12345"],
    ["DELETE", "/api/work-projects/abc12345"], ["PUT", "/api/work-projects/abc12345/bots/bot-1"], ["GET", "/api/work-projects/abc12345/files"],
    ["GET", "/api/work-projects/abc12345/files/a.txt"], ["PUT", "/api/work-projects/abc12345/files/a.txt"], ["POST", "/api/work-projects/abc12345/conversations"],
    ["PUT", "/api/work-projects/abc12345/huddle"], ["DELETE", "/api/work-projects/abc12345/huddle"]] as const) {
    expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
  }
});

describe("the project routes", () => {
  it("create, change and delete a project, telling the clients each time", async () => {
    const { call, told } = await serve();
    const made = await call("POST", "/api/work-projects", { name: "Shop", instructions: "Euros only." });
    expect(made.status).toBe(201);
    const id = made.body.project.id as string;
    expect((await call("PATCH", `/api/work-projects/${id}`, { description: "The relaunch", model: { instanceId: "claude", model: "opus" } })).body.project).toMatchObject({ description: "The relaunch", model: { instanceId: "claude", model: "opus" } });
    expect((await call("PATCH", `/api/work-projects/${id}`, { botIds: ["bot-9"] })).status).toBe(400);
    expect((await call("PATCH", `/api/work-projects/${id}`, { threads: [] })).status).toBe(400);
    expect((await call("PATCH", `/api/work-projects/${id}`, { model: "opus" })).status).toBe(400);
    expect((await call("GET", "/api/work-projects")).body.projects).toHaveLength(1);
    expect((await call("DELETE", `/api/work-projects/${id}`)).status).toBe(200);
    expect((await call("GET", `/api/work-projects/${id}`)).status).toBe(404);
    expect(told()).toBe(3);
  });

  it("open a conversation only for a member, in the project's own folder, and keep it in that project", async () => {
    const { call, projects, opened } = await serve();
    const a = (await call("POST", "/api/work-projects", { name: "A" })).body.project.id as string;
    const b = (await call("POST", "/api/work-projects", { name: "B" })).body.project.id as string;
    expect((await call("POST", `/api/work-projects/${a}/conversations`, { botId: "bot-1" })).status).toBe(409);
    expect((await call("PUT", `/api/work-projects/${a}/bots/ghost`, {})).status).toBe(404);
    for (const id of [a, b]) expect((await call("PUT", `/api/work-projects/${id}/bots/bot-1`, { note: `note for ${id}` })).status).toBe(200);
    const inA = await call("POST", `/api/work-projects/${a}/conversations`, { botId: "bot-1", title: "Kickoff" });
    const inB = await call("POST", `/api/work-projects/${b}/conversations`, { botId: "bot-1" });
    expect(inA.status).toBe(201);
    expect(opened[0]!.cwd.startsWith(join(dirname(projects.filesDir(a)), "conversations"))).toBe(true);
    expect(opened[1]!.cwd.startsWith(join(dirname(projects.filesDir(b)), "conversations"))).toBe(true);
    expect(opened[0]!.cwd).not.toBe(opened[1]!.cwd);
    expect(projects.ofThread(inA.body.threadId)!.id).toBe(a);
    expect(projects.ofThread(inB.body.threadId)!.id).toBe(b);
    expect(projects.sameProject(inA.body.threadId, inB.body.threadId)).toBe(false);
  });

  it("keep each project's files to itself, by any name tried", async () => {
    const { call } = await serve();
    const a = (await call("POST", "/api/work-projects", { name: "A" })).body.project.id as string;
    const b = (await call("POST", "/api/work-projects", { name: "B" })).body.project.id as string;
    expect((await call("PUT", `/api/work-projects/${a}/files/secret.txt`, new TextEncoder().encode("A's secret"))).status).toBe(200);
    expect((await call("GET", `/api/work-projects/${a}/files`)).body.files.map((file: { name: string }) => file.name)).toEqual(["secret.txt"]);
    const got = await call("GET", `/api/work-projects/${a}/files/secret.txt`);
    expect(got.body).toBe("A's secret");
    expect(got.headers.get("content-disposition")).toContain("attachment");
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await call("GET", `/api/work-projects/${b}/files`)).body.files).toEqual([]);
    for (const name of ["secret.txt", "..%2F..%2F" + a + "%2Ffiles%2Fsecret.txt", "%2E%2E%2Fsecret.txt", "..%5Csecret.txt", "%00", "%"]) {
      const tried = await call("GET", `/api/work-projects/${b}/files/${name}`);
      expect([400, 404], name).toContain(tried.status);
      expect(JSON.stringify(tried.body), name).not.toContain("A's secret");
    }
    expect((await call("DELETE", `/api/work-projects/${a}/files/secret.txt`)).status).toBe(200);
    expect((await call("GET", `/api/work-projects/${a}/files/secret.txt`)).status).toBe(404);
  });

  it("name a project's Huddle and let it go, refusing a group chat another project has", async () => {
    const { call, told, rooms } = await serve();
    rooms.push({ id: "group-1", name: "Shop talk", memberIds: [] }, { id: "group-2", name: "Blog talk", memberIds: [] }, { id: "dm-1", name: "A and B", memberIds: [], dm: true });
    const shop = (await call("POST", "/api/work-projects", { name: "Shop" })).body.project;
    const blog = (await call("POST", "/api/work-projects", { name: "Blog" })).body.project;
    const before = told();
    const named = await call("PUT", `/api/work-projects/${shop.id}/huddle`, { groupId: "group-1" });
    expect([named.status, named.body.project.huddleGroupId]).toEqual([200, "group-1"]);
    expect(told()).toBe(before + 1);
    expect((await call("PUT", `/api/work-projects/${blog.id}/huddle`, { groupId: "group-1" })).status).toBe(409);
    expect((await call("PUT", `/api/work-projects/${blog.id}/huddle`, {})).status).toBe(400);
    expect((await call("GET", `/api/work-projects/${shop.id}/huddle`)).status).toBe(405);
    const gone = await call("DELETE", `/api/work-projects/${shop.id}/huddle`);
    expect([gone.status, gone.body.project.huddleGroupId]).toEqual([200, undefined]);
    expect((await call("PUT", "/api/work-projects/nosuchproject/huddle", { groupId: "group-2" })).status).toBe(404);
    // Only a group chat that exists, and never a direct-message channel.
    expect((await call("PUT", `/api/work-projects/${blog.id}/huddle`, { groupId: "no-such-room" })).status).toBe(404);
    expect((await call("PUT", `/api/work-projects/${blog.id}/huddle`, { groupId: "dm-1" })).status).toBe(404);
    expect((await call("POST", "/api/work-projects", { name: "Ghost", huddleGroupId: "no-such-room" })).status).toBe(404);
    // Two people opening an empty Huddle at once: the first room to arrive is the Huddle, the second is refused.
    expect((await call("PUT", `/api/work-projects/${blog.id}/huddle`, { groupId: "group-1" })).status).toBe(200);
    expect((await call("PUT", `/api/work-projects/${blog.id}/huddle`, { groupId: "group-2" })).status).toBe(409);
    expect((await call("GET", `/api/work-projects/${blog.id}`)).body.project.huddleGroupId).toBe("group-1");
  });

  it("puts a bot in or out of the project and its Huddle in one save, or changes neither", async () => {
    const { call, rooms, working, refused } = await serve();
    rooms.push({ id: "group-1", name: "Shop Huddle", memberIds: ["bot-1", "bot-2"] });
    const shop = (await call("POST", "/api/work-projects", { name: "Shop", botIds: ["bot-1", "bot-2"] })).body.project;
    expect((await call("PUT", `/api/work-projects/${shop.id}/huddle`, { groupId: "group-1" })).status).toBe(200);
    const bots = async () => (await call("GET", `/api/work-projects/${shop.id}`)).body.project.botIds as string[];

    // While the Huddle works nobody moves: the bot stays in both, never out of the project and still in its Huddle.
    working.add("group-1");
    expect((await call("DELETE", `/api/work-projects/${shop.id}/bots/bot-2`)).status).toBe(409);
    expect((await call("PUT", `/api/work-projects/${shop.id}/bots/bot-3`, {})).status).toBe(409);
    expect([await bots(), rooms[0]!.memberIds]).toEqual([["bot-1", "bot-2"], ["bot-1", "bot-2"]]);
    // A note is no move, and saves.
    expect((await call("PUT", `/api/work-projects/${shop.id}/bots/bot-2`, { note: "writes the copy" })).status).toBe(200);
    working.clear();

    expect((await call("PUT", `/api/work-projects/${shop.id}/bots/bot-3`, {})).status).toBe(200);
    expect([await bots(), rooms[0]!.memberIds]).toEqual([["bot-1", "bot-2", "bot-3"], ["bot-1", "bot-2", "bot-3"]]);
    expect((await call("DELETE", `/api/work-projects/${shop.id}/bots/bot-2`)).status).toBe(200);
    expect([await bots(), rooms[0]!.memberIds]).toEqual([["bot-1", "bot-3"], ["bot-1", "bot-3"]]);

    // A list the room refuses leaves the project as it was, its note included.
    refused.set("group-1", "pause this room's team-goal routine first");
    const kept = await call("DELETE", `/api/work-projects/${shop.id}/bots/bot-3`);
    expect([kept.status, kept.body.error]).toEqual([400, "pause this room's team-goal routine first"]);
    expect([await bots(), rooms[0]!.memberIds]).toEqual([["bot-1", "bot-3"], ["bot-1", "bot-3"]]);
    refused.clear();

    // The last bot out: a Huddle cannot be empty, so it leaves the project as a group chat of its own.
    expect((await call("DELETE", `/api/work-projects/${shop.id}/bots/bot-3`)).status).toBe(200);
    const last = await call("DELETE", `/api/work-projects/${shop.id}/bots/bot-1`);
    expect([last.status, last.body.project.botIds, last.body.project.huddleGroupId]).toEqual([200, [], undefined]);
    expect(rooms[0]!.memberIds).toEqual(["bot-1"]);
  });

  it("give every group chat that never had a project one of its own when projects are listed, once", async () => {
    const { call, rooms, told, projects } = await serve();
    rooms.push({ id: "group-1", name: `  Launch   room ${"x".repeat(90)}`, memberIds: ["bot-nova", "gone", "bot-nova", "bot-atlas"] }, { id: "group-2", name: "", memberIds: [] }, { id: "dm-1", name: "A and B", memberIds: ["bot-nova"], dm: true });
    const before = told();
    const [first, second] = await Promise.all([call("GET", "/api/work-projects"), call("GET", "/api/work-projects")]);
    expect(first.body.projects).toHaveLength(2);
    expect(second.body.projects.map((one: any) => one.id).sort()).toEqual(first.body.projects.map((one: any) => one.id).sort());
    expect(told()).toBe(before + 1);
    const launch = first.body.projects.find((one: any) => one.huddleGroupId === "group-1");
    expect(launch).toMatchObject({ botIds: ["bot-nova", "bot-atlas"], threads: [] });
    expect(launch.name).toHaveLength(80);
    expect(launch.name.startsWith("Launch room x")).toBe(true);
    expect(first.body.projects.find((one: any) => one.huddleGroupId === "group-2").name).toBe("Group chat");
    expect((await call("GET", "/api/work-projects")).body.projects).toHaveLength(2);
    expect(told()).toBe(before + 1);
    // A project of the same name is never joined: the group chat gets its own, and both stand.
    rooms.push({ id: "group-3", name: "Group chat", memberIds: [] });
    expect((await call("GET", "/api/work-projects")).body.projects.filter((one: any) => one.name === "Group chat")).toHaveLength(2);
    expect(projects.list().filter((one) => one.huddleGroupId).length).toBe(3);
  });

  it("give a project a new Huddle when the group chat that was its Huddle has been deleted", async () => {
    const { call, rooms } = await serve();
    rooms.push({ id: "group-1", name: "Launch", memberIds: [] });
    const [project] = (await call("GET", "/api/work-projects")).body.projects;
    rooms.length = 0;
    rooms.push({ id: "group-2", name: "Launch Huddle", memberIds: [] });
    const linked = await call("PUT", `/api/work-projects/${project.id}/huddle`, { groupId: "group-2" });
    expect([linked.status, linked.body.project.huddleGroupId]).toEqual([200, "group-2"]);
    // The new group chat is this project's, and is given no second project of its own.
    expect((await call("GET", "/api/work-projects")).body.projects).toHaveLength(1);
  });

  it("delete a project and leave its group chat alone: it stands on its own and is given no new project", async () => {
    const { call, rooms } = await serve();
    rooms.push({ id: "group-1", name: "Launch", memberIds: ["bot-nova"] });
    const [project] = (await call("GET", "/api/work-projects")).body.projects;
    expect(project.huddleGroupId).toBe("group-1");
    expect((await call("DELETE", `/api/work-projects/${project.id}`)).status).toBe(200);
    expect((await call("GET", "/api/work-projects")).body.projects).toEqual([]);
    expect((await call("GET", "/api/work-projects")).body.projects).toEqual([]);
    // The person may still make it a project's Huddle themselves.
    const again = await call("POST", "/api/work-projects", { name: "Launch again", huddleGroupId: "group-1" });
    expect([again.status, again.body.project.huddleGroupId]).toEqual([201, "group-1"]);
  });

  it("make one project for a group chat however many pages ask at once, with the bots of it that still exist", async () => {
    const { call, projects, rooms } = await serve();
    rooms.push({ id: "group-1", name: "Spring launch", memberIds: [] });
    const body = { name: "Spring launch", huddleGroupId: "group-1", botIds: ["bot-nova", "gone", "bot-atlas"] };
    const made = await Promise.all([call("POST", "/api/work-projects", body), call("POST", "/api/work-projects", body), call("POST", "/api/work-projects", { ...body, name: "A second name" })]);
    expect(new Set(made.map((answer) => answer.body.project.id)).size).toBe(1);
    expect(projects.list()).toHaveLength(1);
    expect(made[0]!.body.project).toMatchObject({ name: "Spring launch", huddleGroupId: "group-1", botIds: ["bot-nova", "bot-atlas"] });
    expect((await call("POST", "/api/work-projects", { name: "Bad", botIds: [7] })).status).toBe(400);
  });

  it("drop a deleted conversation from its project when the projects are next listed", async () => {
    const { call, threads } = await serve();
    const a = (await call("POST", "/api/work-projects", { name: "A" })).body.project.id as string;
    await call("PUT", `/api/work-projects/${a}/bots/bot-1`, {});
    const opened = await call("POST", `/api/work-projects/${a}/conversations`, { botId: "bot-1" });
    threads.delete(opened.body.threadId);
    expect((await call("GET", "/api/work-projects")).body.projects[0].threads).toEqual([]);
  });
});

it("does not delete a project a bot is still working in, and never leaves a conversation it could not record", async () => {
  const { call, projects, busy, discarded } = await serve();
  const a = (await call("POST", "/api/work-projects", { name: "A" })).body.project.id as string;
  await call("PUT", `/api/work-projects/${a}/bots/bot-1`, {});
  const opened = await call("POST", `/api/work-projects/${a}/conversations`, { botId: "bot-1" });
  busy.add(opened.body.threadId);
  expect((await call("DELETE", `/api/work-projects/${a}`)).status).toBe(409);
  busy.clear();
  const add = projects.addThread;
  projects.addThread = () => { throw new WorkProjectError("disk full", 500); };
  await call("POST", `/api/work-projects/${a}/conversations`, { botId: "bot-1" }).catch(() => {});
  projects.addThread = add;
  expect(discarded).toHaveLength(1);
  expect(projects.fences(discarded[0])).toBe(false);
});

it("takes an upload as it arrives and refuses one past the limit without keeping any of it", async () => {
  const { call, projects } = await serve();
  const a = (await call("POST", "/api/work-projects", { name: "A" })).body.project.id as string;
  expect((await call("PUT", `/api/work-projects/${a}/files/small.bin`, new Uint8Array(70_000).fill(7))).status).toBe(200);
  expect(projects.files(a)).toEqual([expect.objectContaining({ name: "small.bin", bytes: 70_000 })]);
  const got = await call("GET", `/api/work-projects/${a}/files/small.bin`);
  expect(got.headers.get("content-length")).toBe("70000");
});
