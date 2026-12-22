import { describe, expect, it } from "vitest";

import type { Message } from "@/state/store";
import { messageBehindStep } from "./behind-step";

let n = 0;
const row = (more: Partial<Message>): Message => ({ id: `m${++n}`, role: "bot", kind: "text", at: n, ...more } as Message);
const ask = (text: string, steered = false) => row({ role: "user", text, ...(steered ? { steered: true } : {}) });
const call = (ok?: boolean) => row({ kind: "activity", tool: { name: "Bash", itemId: `i${n}`, ...(ok === undefined ? {} : { ok }) } as Message["tool"] });

describe("the message a working bot holds behind a running step", () => {
  it("is the person's message sent into a turn whose tool call is still running", () => {
    const sent = ask("Is the PR up yet?", true);
    expect(messageBehindStep([ask("Watch CI"), call(), sent], true)).toBe(sent.id);
  });

  it("is the newest one when several wait", () => {
    const newest = ask("And the tests?", true);
    expect(messageBehindStep([ask("Watch CI"), call(), ask("Is the PR up yet?", true), newest], true)).toBe(newest.id);
  });

  it("is none once the bot has done anything after it", () => {
    expect(messageBehindStep([ask("Watch CI"), call(), ask("Is the PR up yet?", true), row({ text: "Not yet." })], true)).toBeNull();
    expect(messageBehindStep([ask("Watch CI"), call(), ask("Is the PR up yet?", true), call()], true)).toBeNull();
  });

  it("is none when no call of this ask is still running", () => {
    expect(messageBehindStep([ask("Watch CI"), call(true), ask("Is the PR up yet?", true)], true)).toBeNull();
    expect(messageBehindStep([ask("Watch CI"), call(false), ask("Is the PR up yet?", true)], true)).toBeNull();
    expect(messageBehindStep([ask("Watch CI"), row({ text: "On it." }), ask("Is the PR up yet?", true)], true)).toBeNull();
    expect(messageBehindStep([ask("Earlier"), call(), ask("Watch CI"), ask("Is the PR up yet?", true)], true)).toBeNull();
  });

  it("is none when the bot is not working, and for a message that started its own turn", () => {
    expect(messageBehindStep([ask("Watch CI"), call(), ask("Is the PR up yet?", true)], false)).toBeNull();
    expect(messageBehindStep([ask("Watch CI"), call()], true)).toBeNull();
    expect(messageBehindStep([], true)).toBeNull();
  });

  it("does not count a status line as a running call", () => {
    expect(messageBehindStep([ask("Watch CI"), row({ kind: "activity", tool: { name: "Stopped a step" } as Message["tool"] }), ask("Now?", true)], true)).toBeNull();
  });
});
