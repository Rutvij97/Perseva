// What a person typed or said is never logged: a message can open with a password or a key. Its length is enough to
// trace a stuck turn; a turn spoken on a Live call shows `text=(spoken)`.

export interface TurnStartLog {
  botId: string;
  text: string;
  images: number;
  depth: number;
  card: boolean;
  spoken: boolean;
}

export function turnStartLogLine(turn: TurnStartLog): string {
  const text = turn.spoken ? "(spoken)" : `(${turn.text.length} chars)`;
  return `[psv-turn] bot=${turn.botId} text=${text} images=${turn.images} depth=${turn.depth} card=${turn.card}`;
}
