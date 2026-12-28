import { describe, expect, it } from "vitest";

import { serverLine } from "./server-lines.ts";

describe("serverLine", () => {
  it("writes the line with its values filled in", () => {
    expect(serverLine(undefined, "server.reports.sent", { report: "r-1" })).toBe("Sent to the Perseva team (report r-1).");
    expect(serverLine("en", "server.reports.when.minutes", { count: 5 })).toBe("in about 5 minutes");
  });

  it("writes English whatever language it is asked for", () => {
    for (const language of [undefined, "en", "de-AT", "pt-br", "zh-Hant"]) expect(serverLine(language, "server.reports.when.soon")).toBe("as soon as it can");
  });

  it("leaves a {name} it was given no value for as it is", () => {
    expect(serverLine("en", "server.reports.refused", {})).toBe("The Perseva team's server refused this bug report, so nothing was sent: {detail}.");
  });
});
