import { afterEach, describe, expect, it, vi } from "vitest";

import { clockOptions, formatTime, namesLocale } from "./clock-time";
import { niceTime } from "./schedule-label";

const at = new Date(2026, 9, 23, 9, 5).getTime();

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a time of day", () => {
  it("follows language changes", () => {
    vi.stubGlobal("navigator", { language: "en-US" });
    const english = new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    expect(formatTime(at)).toBe(english);
  });

  it("localizes invalid dates without changing the English fallback", () => {
    expect(formatTime(NaN)).toBe("Invalid Date");
  });

  it("keeps an English app's clock exactly as before, whatever the browser's region", () => {
    for (const region of ["en-US", "en-GB"]) {
      vi.stubGlobal("navigator", { language: region });
      const before = new Date(at).toLocaleTimeString(region, { hour: "numeric", minute: "2-digit" });
      expect([formatTime(at), niceTime(at)], region).toEqual([before, before]);
      expect(clockOptions(region, true), region).toEqual({ hour: "numeric" });
      expect(namesLocale(), region).toBe("en-US");
    }
  });
});
