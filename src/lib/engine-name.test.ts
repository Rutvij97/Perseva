import { describe, expect, it } from "vitest";

import { engineDisplayName } from "./engine-name";

describe("engineDisplayName", () => {
  it("keeps the server's default names and a name the person gave", () => {
    expect(engineDisplayName({ instanceId: "claudeApi", displayName: "Claude (API key)" })).toBe("Claude (API key)");
    expect(engineDisplayName({ instanceId: "claudeApi", displayName: "Work key" })).toBe("Work key");
    expect(engineDisplayName({ instanceId: "codex", displayName: "ChatGPT plan" })).toBe("ChatGPT plan");
  });
});
