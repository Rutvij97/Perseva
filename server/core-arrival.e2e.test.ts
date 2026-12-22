// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-omb.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const FAKE_MCP = fileURLToPath(new URL("./testing/fake-mcp-server.ts", import.meta.url));

it("a bot that adds a connection mid-step is carried into its next step by the app, with the connection loaded and no message from the person", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "perseva-arrival-"));
  const gate = join(scratch, "finish");
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });
  const { url } = fixture.info;
  const api = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url, ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const dump = (): any => { try { return JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")); } catch { return null; } };
  const said = (text: string) => JSON.stringify(dump()?.prompt ?? "").includes(text);
  const idle = () => expect.poll(async () => (await api("GET", "/api/bots")).body.bots.every((bot: any) => !bot.busy), { timeout: hostTimeout(30_000) }).toBe(true);
  const fromPerson = async (threadId: string) => ((await api("GET", `/api/threads/${threadId}/messages`)).body.messages as any[]).filter((message) => message.role === "user" && message.kind === "text").map((message) => message.text);
  const add = (name: string, token: string) => api("POST", "/api/internal/mcp-servers", { action: "add", name, command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", FAKE_MCP] }, token);
  try {
    const core = (await api("POST", "/api/bots", { name: "Carrier" })).body.bot;
    expect((await api("PATCH", `/api/bots/${core.id}`, { approvalMode: "full" })).status).toBe(200);
    expect((await api("POST", `/api/bots/${core.id}/messages`, { threadId: core.threadId, text: "Connect the second notes server and list my notes", sendId: "arrival-e2e-send-0001" })).status).toBe(202);
    await expect.poll(() => said("Connect the second notes server"), { timeout: hostTimeout(30_000) }).toBe(true);
    expect(dump().mcpConfig.mcpServers["notes-two"], "not there in the step that adds it").toBeUndefined();
    const added = await add("notes-two", dump().mcpConfig.mcpServers.agents.env.OMB_COMMS_TOKEN);
    expect(added.status).toBe(201);
    expect(added.body.text).toContain("Its tools arrive in your next step, which starts by itself as soon as this one ends.");
    expect(added.body.text).not.toMatch(/next turn/);
    writeFileSync(gate, "");

    // The app starts the next step itself, in its own voice, and that step is launched with the new connection.
    await expect.poll(() => said("what you changed in your last step is loaded now (MCP server notes-two added)"), { timeout: hostTimeout(60_000) }).toBe(true);
    expect(JSON.stringify(dump().prompt)).toContain("This is not a message from the person.");
    expect(dump().mcpConfig.mcpServers["notes-two"]).toBeTruthy();
    await idle();
    expect(await fromPerson(core.threadId), "the person wrote once").toEqual(["Connect the second notes server and list my notes"]);
    const replies = ((await api("GET", `/api/threads/${core.threadId}/messages`)).body.messages as any[]).filter((message) => message.role === "bot" && message.kind === "text");
    expect(new Set(replies.flatMap((message) => (message.turnId ? [message.turnId] : []))).size, "two steps: the one that added it, and the one the app started").toBe(2);
  } finally {
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, hostTimeout(240_000));
