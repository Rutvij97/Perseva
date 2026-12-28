// Projects (server/work-projects.ts). Every path here is admin-only by the default rule in request-auth.ts: no
// chat-only session and no bot's tool can read or change a project.
import { createReadStream } from "node:fs";

import { WorkProjectError, type WorkProject, type WorkProjects } from "../work-projects.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface WorkProjectRouteDeps {
  projects: WorkProjects;
  botExists(botId: string): boolean;
  /** The bots or group chats file was there but could not be read. */
  registryUnreadable?(): boolean;
  /** Opens a conversation of the bot's in `cwd`, on the bot's own model: a project's model is a suggestion the person takes up. */
  startConversation(botId: string, input: { title?: string; cwd: string }): { threadId: string } | null;
  /** Whether a bot's conversation still exists: what does not is dropped from every project before they are listed. */
  threadExists(botId: string, threadId: string): boolean;
  threadBusy(botId: string, threadId: string): boolean;
  /** Removes a conversation that was opened for a project and could not be recorded as its. */
  discardConversation(botId: string, threadId: string): void;
  /** The group chats there are: a Huddle is one of these, and each that was never a project's is given a project. */
  groups(): ReadonlyArray<{ id: string; name: string; memberIds: readonly string[]; dm?: boolean }>;
  /** Every client is told the projects changed. */
  told(): void;
  /** A project's Huddle as a group chat. `blocked`: it is working or waiting on the person, so its members cannot
   * change now. `setMembers` throws, with a `status`, when the room refuses the list. */
  huddle: { blocked(groupId: string): boolean; setMembers(groupId: string, memberIds: string[]): void };
}

const decoded = (part: string): string => { try { return decodeURIComponent(part); } catch { throw new WorkProjectError("that is not a file name this project can keep"); } };

export function createWorkProjectRoutes(deps: WorkProjectRouteDeps): RouteHandler {
  const { projects } = deps;
  // One project whose folder cannot be read just now is listed without its files: the others are still shown.
  const shown = (project: WorkProject) => { let files: ReturnType<typeof projects.files> = []; try { files = projects.files(project.id); } catch { /* listed without them */ } return { ...project, files }; };
  return async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/work-projects" && !path.startsWith("/api/work-projects/")) return PASS;
    const [id, part, rest] = path.slice("/api/work-projects".length).split("/").slice(1) as [string?, string?, string?];
    const object = async (): Promise<Record<string, unknown>> => {
      const body = await readBody(req);
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new WorkProjectError("body must be a JSON object");
      return body as Record<string, unknown>;
    };
    /** A Huddle is a group chat that exists, and never a direct-message channel. */
    const room = (groupId: unknown): void => {
      if (typeof groupId === "string" && groupId.trim() && !deps.groups().some((group) => group.id === groupId.trim() && !group.dm)) throw new WorkProjectError("no such group chat", 404);
    };
    try {
      if (!id) {
        if (method === "GET") {
          if (projects.damaged()) throw new WorkProjectError("the projects file on this server could not be read, so projects are switched off until it is repaired", 503);
          // With the bots file unread nobody is known to be gone: nothing is unlinked on its word.
          if (!deps.registryUnreadable?.()) projects.prune({ bot: deps.botExists, thread: deps.threadExists });
          if (projects.adopt(deps.groups(), deps.botExists) > 0) deps.told();
          return json(res, 200, { projects: projects.list().map(shown) });
        }
        if (method !== "POST") return json(res, 405, { error: "method not allowed" });
        const body = await object();
        // A project made for a group chat (its Huddle) starts with that chat's bots; one that no longer exists is left out.
        const botIds = Array.isArray(body.botIds) ? body.botIds.filter((botId) => typeof botId !== "string" || deps.botExists(botId)) : body.botIds;
        if (body.huddleGroupId !== undefined) room(body.huddleGroupId);
        const project = projects.create({ ...body, ...(botIds === undefined ? {} : { botIds }) } as { name: unknown });
        deps.told();
        return json(res, 201, { project: shown(project) });
      }
      if (!part) {
        if (method === "GET") { const project = projects.get(id); return project ? json(res, 200, { project: shown(project) }) : json(res, 404, { error: "no such project" }); }
        if (method === "PATCH") {
          const body = await object();
          const allowed = new Set(["name", "description", "instructions", "emoji", "model"]);
          const unknown = Object.keys(body).find((key) => !allowed.has(key));
          if (unknown) throw new WorkProjectError(`a project has no "${unknown}" to change`);
          const project = projects.patch(id, body);
          deps.told();
          return json(res, 200, { project: shown(project) });
        }
        if (method === "DELETE") {
          // A turn still running in the project would go on writing its files after the project had gone from the page.
          if (projects.get(id)?.threads.some((thread) => deps.threadBusy(thread.botId, thread.threadId))) throw new WorkProjectError("a bot is still working in this project; stop it first", 409);
          projects.remove(id); deps.told(); return json(res, 200, { ok: true });
        }
        return json(res, 405, { error: "method not allowed" });
      }
      if (part === "bots" && rest) {
        if (method !== "PUT" && method !== "DELETE") return json(res, 405, { error: "method not allowed" });
        if (method === "PUT" && !deps.botExists(rest)) return json(res, 404, { error: "no such bot" });
        const note = method === "PUT" ? (await object()).note : undefined;
        // A bot put in or taken out of the project is put in or taken out of its Huddle in this same save. Done as a
        // second save by the page, a Huddle that was working kept the bot, and with it the project's instructions and files.
        const before = projects.get(id);
        const huddle = before?.huddleGroupId && deps.groups().some((group) => group.id === before.huddleGroupId) ? before.huddleGroupId : null;
        const was = before?.botIds.includes(rest) === true, wasNote = before?.notes[rest];
        const moves = huddle !== null && was !== (method === "PUT");
        if (moves && deps.huddle.blocked(huddle)) throw new WorkProjectError("this project's Huddle is working or waiting on you: finish that turn first", 409);
        const project = projects.setBot(id, rest, method === "PUT", note);
        // A Huddle cannot be left with nobody in it: with the project's last bot gone it is a group chat of its own again.
        if (moves && project.botIds.length === 0) projects.setHuddle(id, null);
        else if (moves) {
          try { deps.huddle.setMembers(huddle, [...project.botIds]); } catch (error) {
            projects.setBot(id, rest, was, wasNote);
            throw new WorkProjectError(error instanceof Error ? error.message : String(error), (error as { status?: number }).status ?? 409);
          }
        }
        deps.told();
        return json(res, 200, { project: shown(projects.get(id)!) });
      }
      if (part === "huddle" && !rest) {
        if (method !== "PUT" && method !== "DELETE") return json(res, 405, { error: "method not allowed" });
        const groupId = method === "PUT" ? (await object()).groupId : null;
        if (groupId !== null) room(groupId);
        // A Huddle whose group chat has since been deleted holds the place of nothing: it is let go, so the project can be
        // given a new one.
        const held = projects.get(id)?.huddleGroupId;
        if (groupId !== null && held && held !== groupId && !deps.groups().some((group) => group.id === held)) projects.setHuddle(id, null);
        const project = projects.setHuddle(id, groupId);
        deps.told();
        return json(res, 200, { project: shown(project) });
      }
      if (part === "conversations" && !rest && method === "POST") {
        const body = await object();
        const project = projects.get(id);
        if (!project) return json(res, 404, { error: "no such project" });
        if (typeof body.botId !== "string" || !project.botIds.includes(body.botId)) throw new WorkProjectError("that bot does not work on this project", 409);
        if (body.title !== undefined && typeof body.title !== "string") throw new WorkProjectError("title must be text");
        const opened = deps.startConversation(body.botId, { ...(body.title ? { title: body.title as string } : {}), cwd: projects.conversationDir(id) });
        if (!opened) return json(res, 500, { error: "couldn't open that conversation" });
        // A conversation that could not be put in the project must not be left as an ordinary one holding its folder.
        try { projects.addThread(id, body.botId, opened.threadId); } catch (error) { deps.discardConversation(body.botId, opened.threadId); throw error; }
        deps.told();
        return json(res, 201, { threadId: opened.threadId, botId: body.botId, project: shown(projects.get(id)!) });
      }
      if (part === "files") {
        if (!rest) return method === "GET" ? json(res, 200, { files: projects.files(id) }) : json(res, 405, { error: "method not allowed" });
        const name = decoded(rest);
        if (method === "PUT") {
          const file = await projects.receiveFile(id, name, req, { keepExisting: true });
          deps.told();
          return json(res, 200, { file });
        }
        if (method === "DELETE") { projects.deleteFile(id, name); deps.told(); return json(res, 200, { ok: true }); }
        if (method !== "GET") return json(res, 405, { error: "method not allowed" });
        const file = projects.openFile(id, name);
        // Never shown in the page's own origin as a document: a file a bot wrote must not run as the app.
        res.writeHead(200, {
          "content-type": "application/octet-stream", "x-content-type-options": "nosniff", "cache-control": "private, no-store", "content-length": String(file.bytes),
          "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        });
        await new Promise<void>((resolve) => {
          const stream = createReadStream("", { fd: file.fd, autoClose: true });
          stream.once("error", () => { res.destroy(); resolve(); });
          stream.once("end", resolve);
          res.once("close", () => { stream.destroy(); resolve(); });
          stream.pipe(res);
        });
        return;
      }
      return json(res, 404, { error: "no such project path" });
    } catch (error) {
      if (error instanceof WorkProjectError) return json(res, error.status, { error: error.message });
      throw error;
    }
  };
}
