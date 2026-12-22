// Copyright (c) 2026 the Perseva authors.
import type { ServerResponse } from "node:http";

import type { json as sendJson } from "../harness/http.ts";
import { PASS } from "../routes/table.ts";
import type { CoreHost } from "./host.ts";

const TOOL = "/api/internal/core/tool";

export interface CoreGoalRouteDeps {
  host: CoreHost;
  /** The bot and conversation the caller's capability was issued for. */
  botId: string;
  threadId: string;
  readBody(): Promise<unknown>;
  /** Why this conversation may not use the named tool, when it may not (a project's conversation keeps the bot's own things and soul as they are). */
  refused?(tool: string): string | undefined;
}

export interface CoreGoalRouteContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
}

/** The call behind the harness's own tools. Runs inside the internal block, after the capability bearer is checked. */
export function createCoreGoalRoutes(deps: CoreGoalRouteDeps) {
  return async (ctx: CoreGoalRouteContext): Promise<typeof PASS | void> => {
    if (ctx.path !== TOOL || ctx.method !== "POST") return PASS;
    if (!deps.host.knows(deps.botId)) return void ctx.json(ctx.res, 403, { error: "No such bot." });
    const body = await deps.readBody();
    const tool = typeof body === "object" && body !== null ? (body as { tool?: unknown }).tool : undefined;
    if (typeof tool !== "string") return void ctx.json(ctx.res, 400, { error: "tool is required" });
    const refusal = deps.refused?.(tool);
    if (refusal) return void ctx.json(ctx.res, 200, { text: refusal, isError: true });
    const result = deps.host.tool(deps.botId, deps.threadId, tool, (body as { input?: unknown }).input);
    return void ctx.json(ctx.res, 200, { text: result.text, ...(result.isError ? { isError: true } : {}) });
  };
}
