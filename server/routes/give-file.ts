// Copyright (c) 2026 the Perseva authors.
// give_file's route behind the agents server: one bot hands a teammate a file (server/bot-file-handoff.ts).
import type { ServerResponse } from "node:http";

import type { SaveBotAttachmentInput } from "../bot-attachment.ts";
import { giveBotFile } from "../bot-file-handoff.ts";
import { PASS } from "./table.ts";

export const GIVE_FILE_PATH = "/api/internal/give-file";

export interface GiveFileContext {
  method: string;
  path: string;
  res: ServerResponse;
  json(res: ServerResponse, status: number, body: Record<string, unknown>): void;
  readBody(): Promise<Record<string, unknown>>;
  /** The bot calling, in a conversation that is its own; null when the conversation is not. */
  from: { name: string } | null;
  /** This turn's count of files given, kept on the turn so it ends with it. */
  turn: { givenFiles?: number };
  perTurn: number;
  /** The teammate named, by id or unique name, as the calling bot may reach them. */
  teammate(raw: string): { id: string; name: string; workspace: string } | { error: string };
  /** Where this turn may hand a file over from. */
  source(path: string): Promise<Omit<SaveBotAttachmentInput, "name">>;
  /** Whether the turn that asked is still the one running: asked again once the copy is whole. */
  stillLive(): boolean;
  /** Answers a file that could not be opened or placed. */
  refuse(error: unknown, path: string, fallback: string): void;
}

export async function giveFileRoute(ctx: GiveFileContext): Promise<typeof PASS | void> {
  if (ctx.method !== "POST" || ctx.path !== GIVE_FILE_PATH) return PASS;
  if (!ctx.from) return ctx.json(ctx.res, 403, { error: "source conversation does not belong to sender" });
  const body = await ctx.readBody(), path = typeof body.path === "string" ? body.path : "";
  const to = ctx.teammate(typeof body.bot_id === "string" ? body.bot_id : "");
  if ("error" in to) return ctx.json(ctx.res, 403, { error: to.error });
  if ((ctx.turn.givenFiles ?? 0) >= ctx.perTurn) return ctx.json(ctx.res, 429, { error: `You already gave ${ctx.perTurn} files this turn. Put the rest in one archive.` });
  // Counted before the copy starts: several calls at once would each see the count as it was.
  ctx.turn.givenFiles = (ctx.turn.givenFiles ?? 0) + 1;
  try {
    const given = await giveBotFile({ source: await ctx.source(path), ...(typeof body.name === "string" ? { name: body.name } : {}), from: ctx.from.name, workspace: to.workspace, stillWanted: ctx.stillLive });
    return ctx.json(ctx.res, 200, { ...given, to: to.name });
  } catch (error) {
    ctx.turn.givenFiles -= 1;
    return ctx.refuse(error, path, "could not give that file");
  }
}
