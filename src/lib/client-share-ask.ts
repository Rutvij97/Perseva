// Copyright (c) 2026 the Perseva authors.

/** A conversation the person asked to share with a client, on its way to the invite form. It is read once. */
let waiting: { botId: string; threadId: string } | null = null;

export function askToShare(botId: string, threadId: string): void {
  waiting = { botId, threadId };
}

export function takeShareAsk(): { botId: string; threadId: string } | null {
  const ask = waiting;
  waiting = null;
  return ask;
}
