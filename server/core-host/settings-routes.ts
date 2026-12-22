// Copyright (c) 2026 the Perseva authors.
import { LEARNING_MODES, learningMode, type LearningMode } from "../../core/learning/policy.ts";
import { DEFAULT_MAX_TURNS } from "../../core/goals/goal.ts";
import { DEFAULT_WALL_CLOCK_MS, NO_PROGRESS_TURNS } from "../../core/goals/loop.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { capsFromConfig, DEFAULT_BACKGROUND_UNITS, DEFAULT_QUESTION_WAIT_SECONDS, DEFAULT_WORK_UNITS, type CoreCapsConfig } from "./caps.ts";

const PATH = "/api/harness/settings";
/** The longest a question may be set to wait, in minutes: a day. The shortest is one minute. */
export const QUESTION_WAIT_MINUTES_MAX = 24 * 60;
export const UNITS_PER_DAY_MAX = 1e12;

/** Every default of the harness in one place: what the owner may change, what is fixed, and what was used today. */
export interface HarnessSettings {
  /** What all bots may spend in a day on work nobody is watching (a goal's own steps, a reminder), in usage units. */
  workUnitsPerDay: number;
  /** The same for upkeep in the background. */
  backgroundUnitsPerDay: number;
  /** How long a question a bot asks waits for the person before the bot is told to carry on. */
  questionWaitMinutes: number;
  /** How a bot on the harness learns from its own finished work: a skill written or mended by itself, one put to the
   * owner first, or none. */
  learning: LearningMode;
  defaults: { workUnitsPerDay: number; backgroundUnitsPerDay: number; questionWaitMinutes: number };
  usedToday: { work: number; background: number };
  /** What is not a setting: the same for every bot, shown so nothing the harness does by itself is a surprise. */
  fixed: { goalTurns: number; goalHours: number; noProgressTurns: number; soulChangesPerDay: number; promiseReminders: number };
}

export interface HarnessSettingsRouteDeps {
  owner(auth: RequestAuth): boolean;
  refusal: string;
  config(): CoreCapsConfig | undefined;
  /** Saves the whole `core` section; what this route does not set is passed through as it was. */
  save(next: CoreCapsConfig): void;
  usedToday(): { work: number; background: number };
}

const whole = (value: unknown, min: number, max: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

export function harnessSettings(config: CoreCapsConfig | undefined, usedToday: { work: number; background: number }): HarnessSettings {
  const caps = capsFromConfig(config);
  return {
    workUnitsPerDay: caps.install.work,
    backgroundUnitsPerDay: caps.install.background,
    questionWaitMinutes: Math.max(1, Math.round((config?.questionWaitSeconds ?? DEFAULT_QUESTION_WAIT_SECONDS) / 60)),
    learning: learningMode(config?.learning),
    defaults: { workUnitsPerDay: DEFAULT_WORK_UNITS, backgroundUnitsPerDay: DEFAULT_BACKGROUND_UNITS, questionWaitMinutes: DEFAULT_QUESTION_WAIT_SECONDS / 60 },
    usedToday,
    fixed: { goalTurns: DEFAULT_MAX_TURNS, goalHours: DEFAULT_WALL_CLOCK_MS / 3_600_000, noProgressTurns: NO_PROGRESS_TURNS, soulChangesPerDay: 1, promiseReminders: 1 },
  };
}

/** The owner reads the harness's defaults and changes the ones that are theirs to set. */
export function createHarnessSettingsRoutes(deps: HarnessSettingsRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (path !== PATH || (method !== "GET" && method !== "PATCH")) return PASS;
    if (!deps.owner(auth)) return json(res, 403, { error: deps.refusal });
    if (method === "GET") return json(res, 200, { settings: harnessSettings(deps.config(), deps.usedToday()) });
    const body = (await readBody(req)) as Record<string, unknown> | null;
    const given = body && typeof body === "object" ? Object.keys(body) : [];
    const known = ["workUnitsPerDay", "backgroundUnitsPerDay", "questionWaitMinutes", "learning"];
    if (!given.length || given.some((key) => !known.includes(key))) return json(res, 400, { error: "Give workUnitsPerDay, backgroundUnitsPerDay, questionWaitMinutes or learning.", code: "unknown-setting" });
    const next: CoreCapsConfig = { ...deps.config() };
    for (const key of ["workUnitsPerDay", "backgroundUnitsPerDay"] as const) {
      if (!(key in body!)) continue;
      const units = whole(body![key], 0, UNITS_PER_DAY_MAX);
      if (units === null) return json(res, 400, { error: `${key} is a whole number of usage units, from 0.`, code: "bad-number" });
      next[key] = units;
    }
    if ("questionWaitMinutes" in body!) {
      const minutes = whole(body!.questionWaitMinutes, 1, QUESTION_WAIT_MINUTES_MAX);
      if (minutes === null) return json(res, 400, { error: `questionWaitMinutes is a whole number of minutes from 1 to ${QUESTION_WAIT_MINUTES_MAX}.`, code: "bad-number" });
      next.questionWaitSeconds = minutes * 60;
    }
    if ("learning" in body!) {
      if (!LEARNING_MODES.includes(body!.learning as LearningMode)) return json(res, 400, { error: "learning is auto, propose or off.", code: "bad-mode" });
      next.learning = body!.learning as LearningMode;
    }
    deps.save(next);
    return json(res, 200, { settings: harnessSettings(deps.config(), deps.usedToday()) });
  };
}
