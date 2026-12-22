// Copyright (c) 2026 the Perseva authors.
import { onSendNow, type ConversationActivity } from "../../core/interrupts/intent.ts";
import type { SendNowOutcome } from "../host/read-now.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";

const SEND_NOW = /^\/api\/bots\/([\w-]+)\/send-now$/;

export interface SendNowRouteDeps {
  /** Whether this caller is shown the bot and the conversation. */
  sees(auth: RequestAuth, botId: string, threadId: string): boolean;
  /** Why this caller may not write in the conversation; null when they may. */
  refusal(auth: RequestAuth, threadId: string): string | null;
  /** Whether a message from the person waits behind a step that is still running. */
  unread(threadId: string): boolean;
  /** Stops the step and runs the waiting message next. */
  stopStep(threadId: string): SendNowOutcome;
}

/** What is asked of the conversation when the person presses Send now. No engine here can cut one call short and keep
 * its turn, so the call is never named interruptible. */
function activityOf(unread: boolean): ConversationActivity {
  return { turnRunning: unread, ...(unread ? { runningTool: { callId: "step", interruptible: false } } : {}), engineCanSteer: true, delegated: [], jobs: [] };
}

/** The person's Send now on a message that waits behind a running step. */
export function createSendNowRoutes(deps: SendNowRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const match = method === "POST" ? path.match(SEND_NOW) : null;
    if (!match) return PASS;
    const botId = match[1]!;
    const body = await readBody(req);
    const threadId = typeof body?.threadId === "string" ? body.threadId : "";
    if (!threadId || !deps.sees(auth, botId, threadId)) return json(res, 404, { error: "There is no such conversation." });
    const refusal = deps.refusal(auth, threadId);
    if (refusal) return json(res, 403, { error: refusal });
    const effects = onSendNow(activityOf(deps.unread(threadId)), false);
    const outcome: SendNowOutcome = effects.rerunStepWithMessageFirst ? deps.stopStep(threadId) : "read";
    return json(res, 200, { ok: true, stopped: outcome === "stopped", outcome });
  };
}
