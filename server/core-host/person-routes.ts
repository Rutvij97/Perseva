// Copyright (c) 2026 the Perseva authors.
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { GoalCardSink } from "./card.ts";
import type { CoreHost } from "./host.ts";

const ONE = /^\/api\/goals\/([\w-]+)$/;
const ACTION = /^\/api\/goals\/([\w-]+)\/(pause|resume|stop|items)$/;
const REFUSED: Record<string, number> = { "unknown-goal": 404, "not-paused": 409, "goal-finished": 409 };

export interface GoalPersonRouteDeps {
  host: Pick<CoreHost, "goals" | "person">;
  card: GoalCardSink["card"];
  /** Why this caller may not see or change the goal's conversation; null when they may. */
  refusal(auth: RequestAuth, conversationId: string, change: boolean): string | null;
}

const texts = (value: unknown): string[] | null =>
  value === undefined ? [] : Array.isArray(value) && value.every((v) => typeof v === "string") && value.length <= 60 ? value : null;

/** The person's side of a goal: read it, pause, resume, stop, and add or cancel items. */
export function createGoalPersonRoutes(deps: GoalPersonRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const one = path.match(ONE);
    const act = path.match(ACTION);
    if (!(one && method === "GET") && !(act && method === "POST")) return PASS;
    const goal = deps.host.goals.get((one ?? act)![1]!);
    if (!goal) return json(res, 404, { error: "There is no such goal." });
    const refusal = deps.refusal(auth, goal.conversationId, Boolean(act));
    if (refusal) return json(res, 403, { error: refusal });
    if (!act) return json(res, 200, { goal: deps.card(goal) });
    const action = act[2] as "pause" | "resume" | "stop" | "items";
    let change: Parameters<CoreHost["person"]>[1];
    if (action === "items") {
      const body = await readBody(req);
      const add = texts(body?.add), cancel = texts(body?.cancel);
      if (!add || !cancel || add.length + cancel.length === 0) return json(res, 400, { error: "Give add (a list of item texts) or cancel (a list of item ids)." });
      change = { add, cancel };
    } else {
      change = action;
    }
    const result = deps.host.person(goal.id, change);
    if (!result.ok) return json(res, REFUSED[result.error] ?? 400, { error: result.message, code: result.error });
    return json(res, 200, { goal: deps.card(result.goal) });
  };
}
