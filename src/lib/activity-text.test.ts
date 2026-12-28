import { describe, expect, it } from "vitest";

import { activityText, routineLineText } from "./activity-text";
import { serverLine } from "../../server/server-lines";

describe("a delegating bot's resumed line", () => {
  it("shows the line in the language the server used without translating it twice", () => {
    const english = serverLine(undefined, "server.teammates.resumedQuestionRestart", { who: "Scout, Ada" });
    expect(english).toBe("Resumed with a question from Scout, Ada after a restart, reviewing");
    expect(activityText({}, english)).toBe(english);
  });
});

describe("server notices", () => {
  const resets = {
    name: "error: This Claude account has reached its weekly limit, which resets Oct 22, 3:00 PM (UTC). Until then, switch this bot to another AI or Claude account.",
    nameCode: "chat.notice.claudeLimitResets",
    nameParams: { limit: "chat.notice.part.weeklyLimit", meanwhile: "chat.notice.part.switchAccount", resetsAt: Date.UTC(2026, 9, 22, 15), timeZone: "UTC" },
  };
  const english = resets.name.slice("error: ".length);

  it("show the server's own English in English, and when a part or the zone cannot be worded", () => {
    expect(activityText(resets, english)).toBe(english);
  });
});

describe("a routine's fixed lines", () => {
  it("are worded by their code, and only a routines.server code", () => {
    expect(routineLineText("routines.server.nothingNew", "Nothing new since the last check")).toBe("Nothing new since the last check");
  });
});
