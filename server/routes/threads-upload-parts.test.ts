// An upload sent in pieces belongs to whoever sent its first piece, under one spelling of its id.
import { rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { json, readBody } from "../harness/http.ts";
import { createUploadOwners } from "../host/member-uploads.ts";
import type { RequestAuth } from "../request-auth.ts";
import { Store } from "../store.ts";
import { dispatchRoutes } from "./table.ts";
import { createThreadRoutes, type ThreadRouteDeps } from "./threads.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const servers: Server[] = [];
const ID = "0f0f0f0f-1111-4222-8333-444444444444";

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

/** A server where the header `x-who` says which person is asking. */
async function serve() {
  const owners = createUploadOwners();
  const claimed: string[] = [];
  const who = (auth: RequestAuth) => (auth as unknown as { who: string }).who;
  const uploads = {
    note: (auth: RequestAuth, name: string) => owners.note(who(auth), name),
    owns: (auth: RequestAuth, name: string) => owners.owns(who(auth), name),
    claim: (auth: RequestAuth, name: string) => { claimed.push(name); return owners.claim(who(auth), name); },
    heldByAnother: (auth: RequestAuth, name: string) => owners.heldByAnother(who(auth), name),
  };
  const deps = { store: new Store(() => sonnet), viewerFor: () => ({}), visibleTo: () => ({ bot: () => true, group: () => true }), workspaceAccess: () => null, desktopMutationToken: () => undefined,
    companionMutationToken: () => undefined, cliOwnerToken: () => undefined, userName: () => "Ana", keptAttachments: () => new Set<string>(), uploads } as unknown as ThreadRouteDeps;
  const routes = [createThreadRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const auth = { kind: "loopback", scopes: ["admin"], who: String(req.headers["x-who"] ?? "ana") } as unknown as RequestAuth;
    try {
      if (!await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, {});
    } catch (error) {
      json(res, (error as { status?: number }).status ?? 500, { error: String((error as Error).message ?? error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const piece = (id: string, offset: number, person: string, body = "abcd") =>
    fetch(`${base}/api/files/parts?uploadId=${encodeURIComponent(id)}&offset=${offset}`, { method: "PUT", body, headers: { "x-who": person, "content-type": "application/octet-stream" } });
  const whole = (path: string, id: string, person: string, type: string) =>
    fetch(`${base}${path}?uploadId=${encodeURIComponent(id)}&name=note.txt`, { method: "POST", body: "tiny", headers: { "x-who": person, "content-type": type } });
  return { piece, whole, claimed };
}

describe("PUT /api/files/parts", () => {
  it("lets the person who sent the first piece send the next, and nobody else", async () => {
    const { piece } = await serve();
    expect((await piece(ID, 0, "ana")).status).toBe(200);
    expect((await piece(ID, 4, "raj")).status, "another person who learned the id").toBe(404);
    expect((await piece(ID, 4, "ana")).status).toBe(200);
  });

  it("does not let a file sent whole take the id of pieces someone else is sending", async () => {
    const { piece, whole } = await serve();
    expect((await piece(ID, 0, "ana")).status).toBe(200);
    expect((await whole("/api/files", ID, "raj", "text/plain")).status).toBe(404);
    expect((await whole("/api/attachments", ID.toUpperCase(), "raj", "image/png")).status).toBe(404);
    expect((await piece(ID, 4, "ana")).status, "the pieces are still there").toBe(200);
  });

  it("knows an upload by one spelling of its id: capitals or spaces round it claim nothing new", async () => {
    const { piece, claimed } = await serve();
    expect((await piece(ID, 0, "ana")).status).toBe(200);
    for (const spelling of [ID.toUpperCase(), ` ${ID} `, ` ${ID.toUpperCase()}`]) {
      expect((await piece(spelling, 0, "raj")).status, JSON.stringify(spelling)).toBe(404);
      expect((await piece(spelling, 4, "raj")).status, JSON.stringify(spelling)).toBe(404);
    }
    expect(new Set(claimed), "one key for every spelling").toEqual(new Set([`parts:${ID}`]));
    expect((await piece(` ${ID.toUpperCase()} `, 4, "ana")).status, "its owner, by any spelling").toBe(200);
  });

  it("refuses an id that is no id before it can claim anything", async () => {
    const { piece, claimed } = await serve();
    expect((await piece("not-an-id", 0, "raj")).status).toBe(400);
    expect((await piece("", 0, "raj")).status).toBe(400);
    expect(claimed).toEqual([]);
  });
});
