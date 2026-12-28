import { describe, expect, it } from "vitest";
import { turnStartLogLine } from "./turn-log.ts";

describe("turnStartLogLine", () => {
  const turn = { botId: "bot-1", text: "what is six times seven", images: 0, depth: 0, card: false };

  it("shows how long a typed prompt is and none of its words, which may open with a password or a key", () => {
    expect(turnStartLogLine({ ...turn, spoken: false })).toBe("[psv-turn] bot=bot-1 text=(23 chars) images=0 depth=0 card=false");
    const line = turnStartLogLine({ ...turn, text: "use sk-live-0123456789abcdef for the API", spoken: false });
    expect(line).not.toContain("sk-live");
    expect(line).toContain("text=(40 chars)");
  });

  it("never logs words spoken on a Live call", () => {
    const line = turnStartLogLine({ ...turn, images: 1, depth: 0, card: true, spoken: true });
    expect(line).not.toContain("six times seven");
    expect(line).toBe("[psv-turn] bot=bot-1 text=(spoken) images=1 depth=0 card=true");
  });
});
