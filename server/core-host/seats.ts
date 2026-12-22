// Copyright (c) 2026 the Perseva authors.
// A bot's place in a conversation. The harness keeps one goal, one working memory and one log for each conversation and
// takes one bot to be in it. A conversation several bots share is, to the harness, one conversation a bot: each is named
// by the shared thread and the bot, so what one bot keeps and is held to there is never another's.

// A place is a folder name to the harness, so its mark is made of letters a folder may hold; no thread's id has it.
const MARK = "__";

export interface SharedConversation {
  members: readonly string[];
  /** The bot whose step is running now, when one is. */
  speaker?: string;
}

/** The thread a place is in: the place itself unless it is one bot's in a shared conversation. */
export function threadOf(seat: string): string {
  const at = seat.indexOf(MARK);
  return at < 0 ? seat : seat.slice(0, at);
}

export function createSeats(shared: (threadId: string) => SharedConversation | undefined) {
  const seat = (botId: string, threadId: string) => `${threadId}${MARK}${botId}`;
  return {
    shared: (threadId: string): boolean => Boolean(shared(threadId)),
    /** This bot's place in the conversation. */
    of: (botId: string, threadId: string): string => (shared(threadId) ? seat(botId, threadId) : threadId),
    /** Every place in the conversation: one for each bot in a shared one. */
    all: (threadId: string): string[] => shared(threadId)?.members.map((botId) => seat(botId, threadId)) ?? [threadId],
    /** The place of the bot whose step is running: in a shared conversation nobody's when no step is. */
    speaking(threadId: string): { seat: string; botId?: string } | undefined {
      const room = shared(threadId);
      if (!room) return { seat: threadId };
      return room.speaker ? { seat: seat(room.speaker, threadId), botId: room.speaker } : undefined;
    },
  };
}

export type Seats = ReturnType<typeof createSeats>;
