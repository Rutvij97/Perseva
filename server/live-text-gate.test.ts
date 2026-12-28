// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import type { RuntimeEvent } from "../shared/runtime-events.ts";
import { LiveTextGate, unsettledStart } from "./live-text-gate.ts";
import { addHeldSecretScrubber, partialSecretStart } from "./redact.ts";

const base = { provider: "claude", threadId: "t1", createdAt: "2026-12-27T00:00:00.000Z", turnId: "turn1", itemId: "item1" };
let n = 0;
const delta = (text: string, over: Partial<RuntimeEvent> = {}): RuntimeEvent => ({ ...base, eventId: `e${++n}`, type: "content.delta", streamKind: "assistant_text", delta: text, ...over } as RuntimeEvent);
const done: RuntimeEvent = { ...base, eventId: "done", type: "turn.completed", ok: true };
const text = (events: RuntimeEvent[]) => events.map((event) => (event.type === "content.delta" ? event.delta : `<${event.type}>`)).join("");

/** Every piece through one gate, then the turn's end: what a page watching live was sent, in order. */
function streamed(pieces: string[]): { sent: string; steps: string[] } {
  const gate = new LiveTextGate();
  const steps = pieces.map((piece) => text(gate.pass(delta(piece))));
  steps.push(text(gate.pass(done)));
  return { sent: steps.join(""), steps };
}

describe("streamed text on its way out", () => {
  it("masks a key that arrives in pieces, which no piece alone gives away", () => {
    const key = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD";
    const { sent, steps } = streamed(["The key is sk-ant-", "api03-abcdefghijklmnop", "qrstuvwxyz0123456789ABCD", " and that is all."]);
    expect(sent).not.toContain("abcdefghijklmnop");
    expect(sent).not.toContain("0123456789ABCD");
    expect(sent).toContain("The key is ");
    expect(sent).toContain(" and that is all.<turn.completed>");
    // Nothing of the key left before the text after it settled it.
    expect(steps.slice(0, 3).join("")).toBe("The key is ");
    expect(key.length).toBeGreaterThan(40);
  });

  it("masks a value by the name before it, sent earlier on the same line", () => {
    const { sent } = streamed(["Set password: ", "hunter2", "hunter2", " in the file.\nAuthorization: Bearer ", "abcdefghijkl", "mnopqrstuvwxyz", "\n"]);
    expect(sent).not.toContain("hunter2");
    expect(sent).not.toContain("abcdefghijklmnopqrstuvwxyz");
    expect(sent).toContain("Set password: ");
    expect(sent).toContain(" in the file.\nAuthorization: Bearer ");
  });

  it("changes nothing in text that holds no secret, and keeps back only its last word", () => {
    const pieces = ["Hel", "lo the", "re, this is a no", "rmal reply.\n\n- one\n- t", "wo\n"];
    const { sent, steps } = streamed(pieces);
    expect(sent).toBe(`${pieces.join("")}<turn.completed>`);
    expect(steps).toEqual(["", "Hello ", "there, this is a ", "normal reply.\n\n- one\n- ", "two\n", "<turn.completed>"]);
  });

  it("lets text with no spaces flow, and gives up on a run too long to be a secret", () => {
    expect(streamed(["这是一个没有空格的句子", "，继续写下去。"]).steps.slice(0, 2)).toEqual(["这是一个没有空格的句子", "，继续写下去。"]);
    const run = "x".repeat(9_000);
    expect(streamed([run]).steps[0]).toBe(run);
  });

  it("shows none of a key block too long to hold, whether or not its last line ever comes", () => {
    const body = "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo".repeat(260); // over the longest ending kept back
    const whole = streamed([`Here: -----BEGIN RSA PRIVATE KEY-----\n${body}`, `\n${body}\n-----END RSA PRIV`, "ATE KEY-----\nDone.\n"]);
    expect(whole.sent).not.toContain("QUJDREVG");
    expect(whole.sent).toBe("Here: -----BEGIN RSA PRIVATE KEY-----\n-----END RSA PRIVATE KEY-----\nDone.\n<turn.completed>");
    const cut = streamed([`-----BEGIN RSA PRIVATE KEY-----\n${body}`, body]);
    expect(cut.sent).toBe("-----BEGIN RSA PRIVATE KEY-----<turn.completed>");
    // Something else happening on the conversation in between does not let the rest of the body through.
    const gate = new LiveTextGate();
    const progress: RuntimeEvent = { ...base, eventId: "p", type: "turn.started" };
    const between = [gate.pass(delta(`-----BEGIN RSA PRIVATE KEY-----\n${body}`)), gate.pass(progress), gate.pass(delta(body)), gate.pass(delta("\n-----END RSA PRIVATE KEY-----\nDone.\n")), gate.close()].map(text).join("");
    expect(between).not.toContain("QUJDREVG");
    expect(between).toContain("Done.");
    // Text written out now inside the block stops at the block's first line, and so does what follows it.
    const flushed = new LiveTextGate();
    expect(text(flushed.pass(delta(`Key: -----BEGIN RSA PRIVATE KEY-----\n${body}`), true))).toBe("Key: -----BEGIN RSA PRIVATE KEY-----");
    expect(text(flushed.pass(delta(body), true))).toBe("");
    // Written out right after the block's first line, the body that follows is still the block's.
    const atLine = new LiveTextGate();
    expect(text(atLine.pass(delta("-----BEGIN RSA PRIVATE KEY-----"), true))).toBe("-----BEGIN RSA PRIVATE KEY-----");
    expect(text(atLine.pass(delta("\nQUJDREVGR0hJ\n-----END RSA PRIVATE KEY-----\nDone.\n"), true))).toBe("\n-----END RSA PRIVATE KEY-----\nDone.\n");
    // Text that only quotes the block's first line is withheld like a block, in the live view only: what a key's layout may be is not guessed at.
    expect(text(new LiveTextGate().pass(delta("It starts with `-----BEGIN RSA PRIVATE KEY-----` and ends alike.\n"), true))).toBe("It starts with `-----BEGIN RSA PRIVATE KEY-----");
    const quotedKey = new LiveTextGate();
    expect([quotedKey.pass(delta("> -----BEGIN RSA PRIVATE KEY-----"), true), quotedKey.pass(delta("\n> QUJDREVGR0hJ\n> -----END RSA PRIVATE KEY-----\nDone.\n"), true)].map(text).join(""))
      .toBe("> -----BEGIN RSA PRIVATE KEY-----\n-----END RSA PRIVATE KEY-----\nDone.\n");
    // An indented body is still the block's body.
    const indented = new LiveTextGate();
    expect([indented.pass(delta("-----BEGIN RSA PRIVATE KEY-----"), true), indented.pass(delta("\n    QUJDREVGR0hJ\n    -----END RSA PRIVATE KEY-----\nDone.\n"), true)].map(text).join(""))
      .toBe("-----BEGIN RSA PRIVATE KEY-----\n-----END RSA PRIVATE KEY-----\nDone.\n");
    // Two pieces of text in one turn, each inside a block: neither forgets the other's.
    const two = new LiveTextGate();
    const second = { itemId: "item2" } as Partial<RuntimeEvent>;
    const both = [two.pass(delta(`-----BEGIN RSA PRIVATE KEY-----\n${body}`)), two.pass(delta(`-----BEGIN RSA PRIVATE KEY-----\n${body}`, second)), two.pass(delta(`${body}\n-----END RSA PRIVATE KEY-----\nOne.\n`)),
      two.pass(delta(`${body}\n-----END RSA PRIVATE KEY-----\nTwo.\n`, second)), two.close()].map(text).join("");
    expect(both).not.toContain("QUJDREVG");
    expect(both).toContain("One.");
    expect(both).toContain("Two.");
    // A short block cut by another event is no different: none of its body before or after.
    const short = new LiveTextGate();
    const cutShort = [short.pass(delta("-----BEGIN RSA PRIVATE KEY-----\nQUJDREVGR0hJ")), short.pass(progress), short.pass(delta("S0xNTk9QUVJTVFVW\n-----END RSA PRIVATE KEY-----\nDone.\n")), short.close()].map(text).join("");
    expect(cutShort).toBe("-----BEGIN RSA PRIVATE KEY-----<turn.started>\n-----END RSA PRIVATE KEY-----\nDone.\n");
  });

  it("holds a private key block from its first line until its last, then masks the body", () => {
    const body = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7";
    const { sent, steps } = streamed(["Here: -----BEGIN RSA PRIV", "ATE KEY-----\n", `${body}\n${body}\n`, "-----END RSA PRIVATE KEY-----\nDone.\n"]);
    expect(steps.slice(0, 3)).toEqual(["Here: ", "", ""]);
    expect(sent).not.toContain(body);
    expect(sent).toContain("-----BEGIN RSA PRIVATE KEY-----");
    expect(sent).toContain("Done.");
    // A piece that ends on the block's last line shows none of the body while that line waits.
    const ended = streamed([`-----BEGIN RSA PRIVATE KEY-----\n${body}\n-----END RSA PRIVATE KEY-----`, "\nDone.\n"]);
    expect(ended.steps[0]).toBe("");
    expect(ended.sent).not.toContain(body);
    // A certificate is no secret and is not held.
    expect(streamed(["-----BEGIN CERTIFICATE-----\nMIIB "]).steps[0]).toBe("-----BEGIN CERTIFICATE-----\nMIIB ");
  });

  it("holds the first words of a held secret until the rest says whether it is one", () => {
    const secret = "correct horse battery staple";
    const remove = addHeldSecretScrubber((value) => value.replaceAll(secret, "••••••"), (value) => partialSecretStart(value, [secret]));
    try {
      const whole = streamed(["It is correct horse ", "battery ", "staple now. "]);
      expect(whole.steps.slice(0, 2)).toEqual(["It is ", ""]);
      expect(whole.sent).toBe("It is •••••• now. <turn.completed>");
      expect(streamed(["It is correct horse ", "riding. "]).sent).toBe("It is correct horse riding. <turn.completed>");
      // A piece that ends on the secret's last word keeps the words before it back with it.
      const atEnd = streamed(["It is correct horse battery staple", " now. "]);
      expect(atEnd.steps[0]).toBe("It is ");
      expect(atEnd.sent).toBe("It is •••••• now. <turn.completed>");
    } finally {
      remove();
    }
  });

  it("sends what is waiting before anything else on the conversation, and keeps conversations and streams apart", () => {
    const gate = new LiveTextGate();
    expect(text(gate.pass(delta("thinking har")))).toBe("thinking ");
    expect(text(gate.pass(delta("other one", { threadId: "t2" })))).toBe("other ");
    // The reply starts: the thinking's last word goes out first, as thinking.
    const next = gate.pass(delta("Answer", { streamKind: "assistant_text", itemId: "item2" } as Partial<RuntimeEvent>));
    expect(next.map((event) => event.type === "content.delta" && event.itemId)).toEqual(["item1"]);
    expect(text(next)).toBe("har");
    const tool: RuntimeEvent = { ...base, eventId: "tool", type: "item.started", itemType: "tool", title: "Bash" } as RuntimeEvent;
    const out = gate.pass(tool);
    expect(text(out)).toBe("Answer<item.started>");
    expect(new Set(out.map((event) => event.eventId)).size).toBe(2);
    expect(text(gate.close())).toBe("one");
    expect(gate.close()).toEqual([]);
  });

  it("never passes on the provider's own copy of the text", () => {
    const gate = new LiveTextGate();
    const sent = gate.pass(delta("some words ", { raw: { source: "native", payload: { text: "some words " } } }));
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toHaveProperty("raw");
  });

  it("says where the unsettled ending starts", () => {
    expect(unsettledStart("all settled. ")).toBe(13);
    expect(unsettledStart("last word")).toBe(5);
    expect(unsettledStart("")).toBe(0);
  });
});
