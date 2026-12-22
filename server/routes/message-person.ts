// The internal call behind a bot's message_person tool: one message to the person here, kept as a line in their inbox
// (host/place-inbox.ts). It sits inside index.ts's /api/internal/ block, so the bot and the conversation are the
// capability's, never a body field.
import type { ServerResponse } from "node:http";
import { z } from "zod";

import type { json as sendJson } from "../harness/http.ts";
import type { PlaceInbox } from "../host/place-inbox.ts";
import { PASS } from "./table.ts";

export const MESSAGE_PERSON_PATH = "/api/internal/people/message";
export const MESSAGE_PERSON_MAX = 2_000;

const bodySchema = z.object({ message: z.string().trim().min(1).max(MESSAGE_PERSON_MAX) });

export interface MessagePersonContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  readBody: () => Promise<unknown>;
}

export function messagePersonRoute(inbox: Pick<PlaceInbox, "message">) {
  return async (ctx: MessagePersonContext): Promise<typeof PASS | void> => {
    if (ctx.path !== MESSAGE_PERSON_PATH) return PASS;
    if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
    const body = bodySchema.safeParse(await ctx.readBody());
    if (!body.success) return ctx.json(ctx.res, 400, { error: `message_person needs message (up to ${MESSAGE_PERSON_MAX} characters).` });
    const sent = inbox.message(ctx.botId, ctx.threadId, body.data.message);
    return ctx.json(ctx.res, sent.status, sent.status === 200 ? { text: sent.text } : { error: sent.text });
  };
}
