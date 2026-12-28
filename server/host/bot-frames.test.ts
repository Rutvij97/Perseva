import { expect, it } from "vitest";

import { createBotFrames } from "./bot-frames.ts";

function world() {
  const state: Record<string, unknown> = { a: { n: 1 }, b: { n: 1 } };
  const out: string[] = [];
  let later: (() => void) | undefined;
  const frames = createBotFrames({
    frame: (botId) => (state[botId] ? { kind: "bot", bot: { id: botId, ...(state[botId] as object) } } : null),
    send: (payload) => void out.push(JSON.stringify(payload)),
    defer: (run) => { later = run; },
  });
  return { state, out, frames, burstOver: () => later?.() };
}

it("sends one frame for a burst of changes to a bot, built from how the bot stands at the end", () => {
  const w = world();
  for (let n = 2; n <= 9; n += 1) { w.state.a = { n }; w.frames.changed("a"); }
  expect(w.out).toEqual([]);
  w.burstOver();
  expect(w.out).toEqual(['{"kind":"bot","bot":{"id":"a","n":9}}']);
});

it("goes out before a frame of another kind, so pages hear things in the order they happened", () => {
  const w = world();
  w.frames.changed("a");
  w.frames.changed("b");
  w.frames.flush();
  w.out.push("message");
  w.burstOver();
  expect(w.out).toEqual(['{"kind":"bot","bot":{"id":"a","n":1}}', '{"kind":"bot","bot":{"id":"b","n":1}}', "message"]);
});

it("keeps its order when sending a frame asks for a flush, as the server's own sender does", () => {
  const state: Record<string, unknown> = { a: { n: 1 }, b: { n: 1 } };
  const out: string[] = [];
  const frames = createBotFrames({
    frame: (botId) => ({ kind: "bot", bot: { id: botId, ...(state[botId] as object) } }),
    send: (payload) => { frames.flush(); out.push((payload.bot as { id: string }).id); },
    defer: () => {},
  });
  frames.changed("a");
  frames.changed("b");
  frames.flush();
  expect(out).toEqual(["a", "b"]);
});

it("does not send a frame equal to the last one for that bot, and sends again once the bot differs or was forgotten", () => {
  const w = world();
  w.frames.changed("a"); w.frames.flush();
  w.frames.changed("a"); w.frames.flush();
  expect(w.out).toHaveLength(1);
  w.state.a = { n: 2 };
  w.frames.changed("a"); w.frames.flush();
  expect(w.out).toHaveLength(2);
  w.frames.forget("a");
  w.frames.changed("a"); w.frames.flush();
  expect(w.out).toHaveLength(3);
  w.frames.sentOther("a");
  w.frames.changed("a"); w.frames.flush();
  expect(w.out).toHaveLength(4);
  w.frames.forget("a");
  delete w.state.a;
  w.frames.changed("a"); w.frames.flush();
  expect(w.out).toHaveLength(4);
});
