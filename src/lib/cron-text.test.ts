import { afterEach, describe, expect, it, vi } from "vitest";

import { cronScheduleLabel } from "../../shared/cron-label";
import { cronPresetText, cronText } from "./cron-text";

const cron = (expression: string) => ({ type: "cron" as const, expression, timeZone: "America/Sao_Paulo" });
const EXPRESSIONS = ["0 9 * * *", "30 8 L * *", "0 9 15 * *", "0 9 25 12 *", "0 9 * * 1-5", "0 17 * * 5", "0 9 * * 1#2", "0 9 * * 0#L", "*/5 * * * *", "0 9 1,15 * *"];

afterEach(() => { vi.unstubAllGlobals(); });

describe("a cron schedule in words", () => {
  it("says in English exactly what the server says", () => {
    expect(cronPresetText(cron("0 9 * * *"))).toBe("Every day at 9:00");
    for (const expression of EXPRESSIONS) expect(cronText(cron(expression)), expression).toBe(cronScheduleLabel(cron(expression)));
  });

  it("says in English exactly what the server says, whatever the browser's region", () => {
    vi.stubGlobal("navigator", { language: "en-GB" });
    for (const expression of [...EXPRESSIONS, "0 9 25 9 *"]) expect(cronText(cron(expression)), expression).toBe(cronScheduleLabel(cron(expression)));
  });
});
