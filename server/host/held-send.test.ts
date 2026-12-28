import { describe, expect, it } from "vitest";
import type { OutboundHold, OutboundHoldBot } from "../outbound-hold.ts";
import { createHeldSend } from "./held-send.ts";

function fixture(over: { confined?: boolean; full?: boolean; answer?: Awaited<ReturnType<OutboundHold["hold"]>>; changed?: boolean } = {}) {
  const seen: Array<Record<string, unknown>> = [];
  const bot = { id: "b1", name: "Ada", color: "blue", outbound: { policy: "allow" } } as OutboundHoldBot;
  const hold: OutboundHold = {
    async hold(input) { seen.push({ step: "hold", outbound: input.bot.outbound, fullAccess: input.fullAccess, calls: input.calls }); return over.answer ?? { ok: true, approved: true }; },
    beforeDispatch(input) { seen.push({ step: "dispatch", outbound: input.bot.outbound, fullAccess: input.fullAccess, approved: input.approved }); if (over.changed) throw new Error("The outbound policy changed. Ask for approval again before sending."); },
  } as OutboundHold;
  const send = createHeldSend({ bot: () => bot, hold: () => hold, confined: () => over.confined === true, full: () => over.full === true });
  return { seen, send: () => send("b1", "t1", "EMAIL_SEND_MESSAGE", { to: ["a@b.example"] }, () => true) };
}

describe("a send by one of the app's own senders", () => {
  it("goes through the bot's own rule, at the turn's own level", async () => {
    const { seen, send } = fixture({ full: true });
    expect(await send()).toEqual({ ok: true });
    expect(seen).toEqual([
      { step: "hold", outbound: { policy: "allow" }, fullAccess: true, calls: [{ slug: "EMAIL_SEND_MESSAGE", arguments: { to: ["a@b.example"] } }] },
      { step: "dispatch", outbound: { policy: "allow" }, fullAccess: true, approved: true },
    ]);
  });

  it("always asks in a turn something outside started, whatever the rule and the level", async () => {
    const { seen, send } = fixture({ confined: true, full: true });
    await send();
    expect(seen.map((one) => [one.outbound, one.fullAccess])).toEqual([[{ policy: "ask" }, false], [{ policy: "ask" }, false]]);
  });

  it("gives the bot the words of a refusal, and of a rule that changed while it waited", async () => {
    expect(await fixture({ answer: { ok: false, text: "the user declined" } }).send()).toEqual({ ok: false, text: "the user declined" });
    expect(await fixture({ changed: true }).send()).toEqual({ ok: false, text: "The outbound policy changed. Ask for approval again before sending." });
  });
});
