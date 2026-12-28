import { afterEach, describe, expect, it, vi } from "vitest";

import { overviewLineText, overviewRoutineText, recentChangeText } from "./bot-overview-text";

describe("an overview routine line", () => {
  it("leaves English to the server, and a status this build does not know to the server's line", () => {
    expect(overviewRoutineText({ name: "Triage", schedule: { type: "interval", everyMinutes: 60 } as never })).toBeNull();
  });
});

describe("the server's other overview lines", () => {
  const lines = [
    "Can use 2 connected apps: gmail, googlecalendar.",
    "Can use 1 connected app: gmail.",
    "Coordinates its department as Chief of Staff.",
    "May also coordinate these departments: General, Research.",
    "Connected apps could not be checked.",
    "Works in /Users/me/project.",
    "Command approvals follow the provider's custom configuration.",
    "Asks before contacting other bots.",
    "Can't use a computer.",
    "Profile proposal cards require your approval.",
    "Knows how to triage incoming bug reports.",
    "Listens for “Orders” webhooks.",
  ];

  it("read exactly as the server wrote them in English", () => {
    for (const line of lines) expect(overviewLineText(line)).toBe(line);
    expect(recentChangeText("soul: 120 → 340 bytes")).toBe("soul: 120 → 340 bytes");
  });
});

describe("coordination lines from a server of any version", () => {
  const LINES: Array<[older: string, newer: string]> = [
    ["Can talk to 1 other bot in its section.", "Can talk to 1 other bot in its department."],
    ["Can talk to 4 other bots in its section.", "Can talk to 4 other bots in its department."],
    ["Can talk to 1 other bot in its allowed teams.", "Can talk to 1 other bot in its allowed departments."],
    ["Can talk to 3 other bots in its allowed teams.", "Can talk to 3 other bots in its allowed departments."],
    ["Coordinates its section as Chief of Staff.", "Coordinates its department as Chief of Staff."],
    ["May also coordinate these teams: General, Research.", "May also coordinate these departments: General, Research."],
  ];

  it("read byte for byte as the server sent them", () => {
    for (const line of LINES.flatMap(([older, newer]) => [older, newer])) {
      expect(overviewLineText(line), line).toBe(line);
    }
  });
});

describe("coordination across every department", () => {
  const lines = ["Can talk to all 3 other bots, in any department.", "Also in charge of these departments: General, Research.", "Can talk to the other bot.", "Talks only to the bots chosen for it."];

  it("keeps the server's words", () => {
    for (const line of lines) expect(overviewLineText(line)).toBe(line);
  });
});

describe("a computer that is not on My Cloud, in English", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(["en-US", "en-GB", "en-AU", "en-IN"])("reads as it did before (%s)", (region) => {
    vi.stubGlobal("navigator", { language: region });
    expect(overviewLineText("Computer preference: Local VM, which isn't available on My Cloud.")).toBe("Works on: Local VM, which isn't available on My Cloud.");
    expect(overviewLineText("Computer preference: this computer, which isn't available on My Cloud.")).toBe("Works on: this computer, which isn't available on My Cloud.");
  });
});
