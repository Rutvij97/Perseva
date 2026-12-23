import { describe, expect, it } from "vitest";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { TOOL_OUTPUT_PREVIEW } from "./host/message-pages.ts";
import { openSse } from "./testing/sse.ts";

describe.skipIf(process.platform === "win32")("a tool step's output on the live stream", () => {
  it("arrives as a preview marked clipped, short output arrives whole, and the step's own address returns the stored output", async () => {
    const long = "one line of output\n".repeat(400);
    const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([
      { name: "Bash", input: { command: "seq 400" }, output: long },
      { name: "Bash", input: { command: "true" }, output: "done" },
    ]) });
    const stream = await openSse(`${fixture.info.url}/api/events`);
    try {
      const control = (args: string[]) => runControlOmb([...args, "--url", fixture.info.url]) as Promise<any>;
      const created = await control(["new-bot", "--name", "Live output fixture"]);
      const target = ["--bot", created.bot.id, "--task", created.bot.activeTaskId];
      await control(["send", ...target, "--text", "Run the two commands"]);
      expect((await control(["wait", ...target, "--timeout", "30"])).status).toBe("settled");

      await stream.until((frame) => frame.message?.tool?.clipped === true);
      await stream.until((frame) => frame.message?.tool?.output === "done");
      const outputs = stream.frames.filter((frame) => (frame.kind === "message" || frame.kind === "message.patch") && frame.message?.tool?.output !== undefined);
      const longFrames = outputs.filter((frame) => frame.message.tool.clipped);
      expect(longFrames.length).toBeGreaterThan(0);
      for (const frame of longFrames) expect(frame.message.tool.output).toBe(long.slice(0, TOOL_OUTPUT_PREVIEW));
      expect(outputs.every((frame) => frame.message.tool.output.length <= TOOL_OUTPUT_PREVIEW)).toBe(true);
      expect(outputs.some((frame) => frame.message.tool.output === "done" && !frame.message.tool.clipped)).toBe(true);

      const step = longFrames[0];
      const whole = await fetch(`${fixture.info.url}/api/threads/${step.threadId}/messages/${step.message.id}/tool`);
      const stored = (await whole.json() as { output: string }).output;
      expect(stored.length).toBeGreaterThan(TOOL_OUTPUT_PREVIEW);
      expect(stored.startsWith(step.message.tool.output)).toBe(true);
    } finally {
      stream.close();
      await fixture.close();
    }
  });
});
