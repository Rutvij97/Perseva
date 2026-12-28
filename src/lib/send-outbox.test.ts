import { beforeEach, describe, expect, it } from "vitest";

import { forgetSendsStartedHere, interruptedSends, noteSendInFlight, settleArrivedSends, settleSendInFlight, type SendInFlight } from "./send-outbox";

function memory() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}
const send = (over: Partial<SendInFlight> = {}): SendInFlight => ({ draftId: "bot:a:t", sendId: "s1", text: "hello", attachments: [], at: 1_000, ...over });

describe("a message that was being sent when the page went away", () => {
  beforeEach(() => forgetSendsStartedHere());
  const cut = (store: ReturnType<typeof memory>, loaded: Parameters<typeof interruptedSends>[1] = { messages: [] }, take?: Parameters<typeof interruptedSends>[2], now = 2_000, draftId = "bot:a:t") =>
    interruptedSends(draftId, loaded, take, now, store);

  it("is handed back after a reload, whole, when the conversation does not show it, and again after another reload until it is settled", () => {
    const store = memory();
    const whole = send({ requestText: "hello [file]", replyToId: "m1", threadId: "t", channelMode: "goal", mentions: ["b"] });
    noteSendInFlight(whole, store);
    forgetSendsStartedHere(); // the reload
    expect(cut(store)).toEqual([whole]);
    expect(cut(store), "this page now has it in hand").toEqual([]);
    forgetSendsStartedHere(); // a second reload before the person did anything
    expect(cut(store)).toEqual([whole]);
    settleSendInFlight("s1", store);
    forgetSendsStartedHere();
    expect(cut(store)).toEqual([]);
  });

  it("stays on record while only the copy shown at the press of Send is on screen: that one has not reached the server", () => {
    const store = memory();
    noteSendInFlight(send(), store);
    settleArrivedSends([{ id: "optimistic-s1", sendId: "s1" }], store);
    forgetSendsStartedHere(); // the reload, before the server answered
    expect(cut(store, { messages: [{ id: "optimistic-s1", sendId: "s1" }] }).map((one) => one.sendId)).toEqual(["s1"]);
    settleArrivedSends([{ id: "m9", sendId: "s1" }], store);
    forgetSendsStartedHere();
    expect(cut(store)).toEqual([]);
  });

  it("hands back every one that was cut off, oldest first, and leaves on record the ones the caller cannot place yet", () => {
    const store = memory();
    noteSendInFlight(send(), store);
    noteSendInFlight(send({ sendId: "s2", text: "second", at: 1_500 }), store);
    forgetSendsStartedHere();
    expect(cut(store, { messages: [{ id: "x", sendId: "later" }] }, (_one, newest) => newest).map((one) => one.sendId)).toEqual(["s2"]);
    expect(cut(store).map((one) => one.sendId), "the one not taken is offered the next time").toEqual(["s1"]);
  });

  it("is left alone while the page that sent it is still open", () => {
    const store = memory();
    noteSendInFlight(send(), store);
    expect(cut(store)).toEqual([]);
  });

  it("is not handed back when it arrived, was settled, is another conversation's, is over a day old, or is from before what is loaded", () => {
    const store = memory();
    const after = (loaded: Parameters<typeof interruptedSends>[1], now = 2_000, draftId = "bot:a:t") => {
      noteSendInFlight(send(), store);
      forgetSendsStartedHere();
      return cut(store, loaded, undefined, now, draftId);
    };
    expect(after({ messages: [{ id: "m1", sendId: "s1" }] })).toEqual([]);
    expect(after({ messages: [] }, 1_000 + 25 * 60 * 60_000)).toEqual([]);
    expect(after({ messages: [{ id: "m7", at: 5_000 }], hasMore: true })).toEqual([]);
    // From before what is loaded, it is kept: once the older messages are there and do not show it, it is offered back.
    forgetSendsStartedHere();
    expect(cut(store, { messages: [{ id: "m0", at: 500 }, { id: "m7", at: 5_000 }], hasMore: true }).map((one) => one.sendId)).toEqual(["s1"]);
    settleSendInFlight("s1", store);
    expect(after({ messages: [] }, 2_000, "bot:b:t")).toEqual([]);
    noteSendInFlight(send({ sendId: "s2" }), store);
    settleSendInFlight("s2", store);
    forgetSendsStartedHere();
    expect(cut(store).map((one) => one.sendId)).toEqual(["s1"]);
  });

  it("is forgotten on this device once the conversation shows it, so sends that arrived never crowd out one that did not", () => {
    const store = memory();
    noteSendInFlight(send({ sendId: "stuck" }), store);
    for (let i = 0; i < 25; i += 1) {
      noteSendInFlight(send({ sendId: `ok${i}` }), store);
      settleArrivedSends([{ id: `m${i}`, sendId: `ok${i}` }, {}], store);
    }
    expect(JSON.parse(store.getItem("psv-sends-in-flight")!)).toHaveLength(1);
    forgetSendsStartedHere();
    expect(cut(store).map((one) => one.sendId)).toEqual(["stuck"]);
  });

  it("survives storage that holds something else, or none at all", () => {
    const store = memory();
    store.setItem("psv-sends-in-flight", "{ not a list");
    expect(cut(store)).toEqual([]);
    noteSendInFlight(send(), undefined);
    expect(interruptedSends("bot:a:t", { messages: [] }, undefined, 2_000, undefined)).toEqual([]);
  });
});
