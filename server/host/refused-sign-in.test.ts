// A real sign-in store and a fake authorization server on loopback. No real service is called and HOME is a temporary folder.
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { McpOAuthManager } from "../mcp-oauth.ts";
import { createRefusedSignIn } from "./refused-sign-in.ts";

let root = "", tokenUrl = "", answer: { status: number; body: Record<string, unknown> } = { status: 200, body: {} };
let tokenServer: Server, asked = 0;
const realHome = process.env.HOME;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "perseva-refused-sign-in-"));
  process.env.HOME = join(root, "home");
  tokenServer = createServer((req, res) => {
    asked += 1;
    req.resume();
    req.on("end", () => res.writeHead(answer.status, { "content-type": "application/json" }).end(JSON.stringify(answer.body)));
  });
  await new Promise<void>((resolve) => tokenServer.listen(0, "127.0.0.1", resolve));
  const address = tokenServer.address();
  tokenUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/token`;
});
afterAll(async () => {
  process.env.HOME = realHome;
  await new Promise<void>((resolve) => tokenServer.close(() => resolve()));
  rmSync(root, { recursive: true, force: true });
});

const TRACKER = "https://tracker.example/mcp";
const servers = { tracker: { type: "http", url: TRACKER, headers: {} }, local: { command: "node", args: ["server.js"] } };
const REFUSED_401 = 'The MCP server "tracker" refused the sign-in or key it was sent (HTTP 401), so nothing ran.';
const REFUSED_403 = 'The MCP server "tracker" refused the sign-in or key it was sent (HTTP 403), so nothing ran.';

let oauth: McpOAuthManager, step: ReturnType<typeof createRefusedSignIn>;
beforeEach(() => {
  asked = 0;
  oauth = new McpOAuthManager({ file: join(mkdtempSync(join(root, "data-")), "mcp-oauth.json") });
  oauth.adopt("tracker", TRACKER, { url: TRACKER, state: "signed-in", clientId: "client-1", tokenEndpoint: tokenUrl, tokens: { access: "old", refresh: "refresh", expiresAt: Date.now() + 3_600_000 } });
  step = createRefusedSignIn({ mcpServers: () => servers, mcpOAuth: oauth });
});

it("a 401 on a tool call renews the sign-in; when the server refuses the renewal, the sign-in ends", async () => {
  answer = { status: 400, body: { error: "invalid_grant" } };
  await step({ tool: "mcp__tracker__list_issues", ok: false, output: REFUSED_401 });
  expect(oauth.authState("tracker", TRACKER)).toBe("needs-sign-in");
});

it("a 401 the renewal fixes leaves it signed in with the new token", async () => {
  answer = { status: 200, body: { access_token: "new", expires_in: 3600 } };
  await step({ tool: "mcp__tracker__list_issues", ok: false, output: REFUSED_401 });
  expect([oauth.authState("tracker", TRACKER), await oauth.accessToken("tracker", TRACKER)]).toEqual(["signed-in", "new"]);
});

it("leaves the sign-in alone for a call that worked, a 403, a tool of no server, and a server with no sign-in", async () => {
  answer = { status: 400, body: { error: "invalid_grant" } };
  await step({ tool: "mcp__tracker__list_issues", ok: true, output: "[]" });
  await step({ tool: "mcp__tracker__list_issues", ok: false, output: REFUSED_403 });
  await step({ tool: "mcp__tracker__list_issues", ok: false });
  await step({ tool: "read_file", ok: false, output: REFUSED_401 });
  await step({ tool: "mcp__local__run", ok: false, output: REFUSED_401.replace("tracker", "local") });
  expect([oauth.authState("tracker", TRACKER), asked]).toEqual(["signed-in", 0]);
});
