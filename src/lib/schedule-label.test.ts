import { describe, expect, it } from "vitest";

import { intervalLabel, scheduleLabel, whenLabel } from "./schedule-label";

describe("schedule labels", () => {
  it.each([
    ["0 9 1 * *", "Monthly on day 1 at 9:00"],
    ["30 8 L * *", "Monthly on the last day at 8:30"],
    ["0 9 1 1 *", "Yearly on January 1 at 9:00"],
    ["0 9 * * 1#2", "Monthly on the second Monday at 9:00"],
    ["0 9 * * 1-5", "Every weekday at 9:00"],
    ["30 17 * * 5", "Weekly on Friday at 17:30"],
    ["0 9 1 * 1", "Cron 0 9 1 * 1"],
    ["*/15 9-17 * * 1-5", "Cron */15 9-17 * * 1-5"],
  ])("labels %s without inventing a meaning for arbitrary expressions", (expression, description) => {
    const schedule = { type: "cron" as const, expression, timeZone: "Asia/Kolkata" };
    expect(scheduleLabel(schedule)).toBe(`${description} India time`);
  });
  it("names intervals", () => {
    expect(intervalLabel(5)).toBe("Every 5 min");
    expect(intervalLabel(60)).toBe("Every hour");
    expect(intervalLabel(120)).toBe("Every 2 hr");
    expect(intervalLabel(90)).toBe("Every 1 hr 30 min");
  });

  it("labels a change by time today and by date otherwise", () => {
    const now = Date.now();
    expect(whenLabel(now)).toBe(new Date(now).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    const lastYear = new Date(now);
    lastYear.setFullYear(lastYear.getFullYear() - 1);
    expect(whenLabel(lastYear.getTime())).toBe(
      lastYear.toLocaleDateString([], { month: "short", day: "numeric" }),
    );
  });
});
