import { describe, expect, it, vi } from "vitest";

import { activityApp, activityLabel, groupActivityByDay, outcomeChip, type ActivityRow } from "./activity";

const row = (overrides: Partial<ActivityRow> = {}): ActivityRow => ({
  at: "2026-09-07T09:00:00.000Z",
  threadId: "t1",
  tool: "Bash",
  app: null,
  label: "Ran a command",
  outcome: "ran",
  ...overrides,
});

describe("groupActivityByDay", () => {
  it("keeps newest-first order and groups rows under their local day", () => {
    // Local-time dates, so the fixture does not depend on the machine's UTC offset.
    const local = (day: number, hour: number) => new Date(2026, 8, day, hour).toISOString();
    const rows = [
      row({ at: local(7, 18) }),
      row({ at: local(7, 9) }),
      row({ at: local(5, 9) }),
    ];
    const groups = groupActivityByDay(rows, new Date(2026, 8, 7, 20));
    expect(groups.map((group) => [group.label, group.rows.length])).toEqual([
      ["Today", 2],
      ["Sat 5 Sep", 1],
    ]);
  });

  it("calls the previous day Yesterday", () => {
    const groups = groupActivityByDay([row({ at: new Date(2026, 8, 6, 12).toISOString() })], new Date(2026, 8, 7, 20));
    expect(groups[0].label).toBe("Yesterday");
  });

  it("returns no groups for no rows", () => {
    expect(groupActivityByDay([], new Date())).toEqual([]);
  });

  it("names the days exactly as before in an English app, whatever the browser's region", () => {
    vi.stubGlobal("navigator", { language: "en-GB" });
    try {
      const groups = groupActivityByDay([row({ at: new Date(2025, 8, 17, 9).toISOString() }), row({ at: new Date(2026, 8, 5, 9).toISOString() })], new Date(2026, 8, 7, 20));
      expect(groups.map((group) => group.label)).toEqual(["Wed 17 Sep 2025", "Sat 5 Sep"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("activityLabel", () => {

  it.each([
    ["decide", "Decide", "activity.tool.team.decide"],
    ["extract", "Extract", "activity.tool.team.extract"],
    ["message_person", "Message person", "activity.tool.team.messagePerson"],
    ["report_bug", "Report bug", "activity.tool.team.reportBug"],
  ])("words %s in pt-BR and keeps its English label unchanged", (tool, label, labelKey) => {
    const entry = row({ tool: `mcp__agents__${tool}`, app: "Team", label, labelKey });
    expect(activityLabel(entry)).toBe(label);
  });
  it("translates the email app's presentation key but keeps its English fallback and wire tool", () => {
    const entry = row({ tool: "mcp__email__EMAIL_SEND_EMAIL", app: "Email", appKey: "activity.app.email", label: "Send email" });
    expect(activityApp(entry)).toBe("Email");
  });

  it("says a known tool's action in the app language, and keeps the server's words for any other key", () => {
    expect(activityLabel(row({ labelKey: "activity.tool.ranCommand" }))).toBe("Ran a command");
  });
});

describe("outcomeChip", () => {
  it("gives every outcome a short word and a tone", () => {
    expect(outcomeChip("ran")).toEqual({ text: "Ran", tone: "ok" });
    expect(outcomeChip("failed")).toEqual({ text: "Failed", tone: "danger" });
    expect(outcomeChip("running")).toEqual({ text: "Running", tone: "accent" });
    expect(outcomeChip("allowed")).toEqual({ text: "Allowed", tone: "ok" });
    expect(outcomeChip("denied")).toEqual({ text: "Denied", tone: "danger" });
    expect(outcomeChip("waiting")).toEqual({ text: "Needs you", tone: "warn" });
  });
});
