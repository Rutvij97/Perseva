// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import type { RuntimeEvent } from "../shared/runtime-events.ts";
import { EventBus } from "./harness/bus.ts";
import { LiveTextGate } from "./live-text-gate.ts";
import { publicRuntimeEvents } from "./public-runtime-event.ts";
import { addHeldSecretScrubber } from "./redact.ts";

const SECRET = "hunter2-held-value";
const base = { eventId: "e1", provider: "claude", threadId: "t1", createdAt: "2026-11-29T00:00:00.000Z", turnId: "turn1", itemId: "item1" };

function shownWithSecretHeld(event: RuntimeEvent): string {
  const bus = new EventBus(async () => {});
  const remove = addHeldSecretScrubber((text) => text.replaceAll(SECRET, "••••••"));
  try {
    // Streamed text waits for what settles its last word: the turn's end here.
    const gate = new LiveTextGate();
    const sent = publicRuntimeEvents(event, (live) => bus.redacted(live), gate);
    if (event.type === "content.delta") sent.push(...gate.close().map((rest) => bus.redacted(rest)));
    return JSON.stringify(sent.length === 1 ? sent[0] : sent);
  } finally {
    remove();
  }
}

describe("a runtime event on the live stream", () => {
  it("masks a held secret wherever the event carries it, a reply's own words included", () => {
    const events: RuntimeEvent[] = [
      { ...base, type: "item.started", itemType: "tool", title: `curl ${SECRET}`, summary: `curl -H 'x-key: ${SECRET}'`, input: `{"key":"${SECRET}"}`, step: { activity: "command", target: `curl ${SECRET}`, detail: `curl ${SECRET} example.com` } },
      { ...base, type: "item.output", itemType: "tool", text: `it printed ${SECRET}` },
      { ...base, type: "item.completed", itemType: "tool", ok: true, output: `it printed ${SECRET}` },
      { ...base, type: "turn.progress", activity: "command", target: `echo ${SECRET}`, detail: `echo ${SECRET} | wc`, tail: ["first line", `it printed ${SECRET}`] },
      { ...base, type: "content.delta", streamKind: "assistant_text", delta: `The password was ${SECRET}.` },
      { ...base, type: "item.completed", itemType: "assistant_text", text: `The password was ${SECRET}.` },
      { ...base, type: "runtime.error", message: `login failed with ${SECRET}` },
      { ...base, type: "item.completed", itemType: "tool", ok: true, raw: { source: "native", payload: { result: [{ text: `it printed ${SECRET}` }] } } },
    ];
    for (const event of events) {
      expect(shownWithSecretHeld(event), event.type).not.toContain(SECRET);
      expect(shownWithSecretHeld(event), event.type).toContain("••••••");
    }
  });

  it("masks what is shaped like a credential, as the log does", () => {
    const shown = shownWithSecretHeld({ ...base, type: "item.completed", itemType: "tool", ok: true, output: "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789" });
    expect(shown).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
  });

  it("keeps an approval request's exact command, command line and files on the server", () => {
    const sent = JSON.parse(shownWithSecretHeld({
      ...base, type: "request.opened", requestType: "permission", tool: "Bash", summary: `run the deploy with ${SECRET}`,
      command: { command: "deploy --target production", cwd: "/home/bot" }, commandLine: "deploy --target production", reads: ["/home/bot/notes.txt"],
    } as RuntimeEvent)) as Record<string, unknown>;
    expect(sent).not.toHaveProperty("command");
    expect(sent).not.toHaveProperty("commandLine");
    expect(sent).not.toHaveProperty("reads");
    expect(sent.summary).toBe("run the deploy with ••••••");
    expect(sent.tool).toBe("Bash");
  });

  it("leaves the event the server works with as it was", () => {
    const event: RuntimeEvent = { ...base, type: "item.completed", itemType: "tool", ok: true, output: `it printed ${SECRET}` };
    shownWithSecretHeld(event);
    expect(event.output).toBe(`it printed ${SECRET}`);
  });
});
