import { describe, expect, it } from "vitest";

import { cronScheduleLabel } from "../shared/cron-label.ts";
import { routineCronText } from "./routine-cron-text.ts";

const expressions = [
  "0 9 * * *", "30 18 L * *", "5 0 14 * *", "15 8 25 12 *", "0 9 * * 1-5", "0 9 * * MON-FRI", "*/5 * * * *",
  ...Array.from({ length: 8 }, (_, day) => `0 9 * * ${day}`),
  ...[1, 2, 3, 4, 5, "L"].flatMap((nth) => Array.from({ length: 8 }, (_, day) => `0 9 * * ${day}#${nth}`)),
];

describe("cron words on a routine request", () => {
  it.each(expressions)("reads %s as the app's schedule label does", (expression) => {
    const schedule = { type: "cron" as const, expression, timeZone: "America/New_York" };
    expect(routineCronText(schedule)).toBe(cronScheduleLabel(schedule));
  });
});
