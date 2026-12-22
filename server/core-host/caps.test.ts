// Copyright (c) 2026 the Perseva authors.
import { expect, it } from "vitest";

import { capsFromConfig, coreConfigSchema, DEFAULT_BACKGROUND_UNITS, DEFAULT_WORK_UNITS, questionWaitMs } from "./caps.ts";

it("uses the defaults unless the owner set a cap, and never accepts a bad number", () => {
  expect(capsFromConfig(undefined)).toEqual({ install: { work: DEFAULT_WORK_UNITS, background: DEFAULT_BACKGROUND_UNITS }, defaultClientRoom: 500_000 });
  expect(capsFromConfig({ workUnitsPerDay: 500, backgroundUnitsPerDay: 0, clientRoomUnitsPerDay: 9 })).toEqual({ install: { work: 500, background: 0 }, defaultClientRoom: 9 });
  expect(capsFromConfig({ workUnitsPerDay: Number.NaN, backgroundUnitsPerDay: -4 })).toMatchObject({ install: { work: DEFAULT_WORK_UNITS, background: DEFAULT_BACKGROUND_UNITS } });
  expect(capsFromConfig({ workUnitsPerDay: 7 }).install).toEqual({ work: 7, background: DEFAULT_BACKGROUND_UNITS });
});

it("waits thirty minutes for an answer unless the owner set another time, never under five seconds", () => {
  expect(questionWaitMs(undefined)).toBe(30 * 60_000);
  expect(questionWaitMs({ questionWaitSeconds: 90 })).toBe(90_000);
  expect(coreConfigSchema.safeParse({ questionWaitSeconds: 4 }).success).toBe(false);
  expect(coreConfigSchema.safeParse({ questionWaitSeconds: 5 }).success).toBe(true);
  expect(coreConfigSchema.safeParse({ somethingElse: 1 }).success).toBe(false);
});

