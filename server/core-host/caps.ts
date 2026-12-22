// Copyright (c) 2026 the Perseva authors.
import { z } from "zod";

import type { GovernorCaps } from "../../core/usage/governor.ts";

/** Deliberately conservative until a baseline day has been measured; the owner raises them in config.json (`core`). */
export const DEFAULT_WORK_UNITS = 30_000_000;
export const DEFAULT_BACKGROUND_UNITS = 3_000_000;
export const DEFAULT_CLIENT_ROOM_UNITS = 500_000;

/** The `core` section of config.json: daily usage caps, in cap units (core/usage). Absent keeps the defaults. */
export const coreConfigSchema = z.object({
  workUnitsPerDay: z.number().int().min(0).max(1e12).optional(),
  backgroundUnitsPerDay: z.number().int().min(0).max(1e12).optional(),
  /** What one client room may use in a day, in cap units. */
  clientRoomUnitsPerDay: z.number().int().min(0).max(1e12).optional(),
  /** "any": a client may chat with a bot whatever its engine is billed by. Absent: only a pay-per-use engine serves clients. */
  clientEngines: z.enum(["any"]).optional(),
  /** How long a question the bot asks waits for the person before the bot is told to carry on. */
  questionWaitSeconds: z.number().int().min(5).max(86_400).optional(),
  /** How a bot on the harness learns skills from its own work. Absent: auto. */
  learning: z.enum(["auto", "propose", "off"]).optional(),
}).strict();

export type CoreCapsConfig = z.infer<typeof coreConfigSchema>;

const valid = (value: number | undefined, fallback: number) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback);

export function capsFromConfig(config: CoreCapsConfig | undefined): GovernorCaps {
  return {
    install: { work: valid(config?.workUnitsPerDay, DEFAULT_WORK_UNITS), background: valid(config?.backgroundUnitsPerDay, DEFAULT_BACKGROUND_UNITS) },
    defaultClientRoom: valid(config?.clientRoomUnitsPerDay, DEFAULT_CLIENT_ROOM_UNITS),
  };
}

export const DEFAULT_QUESTION_WAIT_SECONDS = 30 * 60;

export function questionWaitMs(config: CoreCapsConfig | undefined): number {
  return (config?.questionWaitSeconds ?? DEFAULT_QUESTION_WAIT_SECONDS) * 1_000;
}
