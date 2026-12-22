// Copyright (c) 2026 the Perseva authors.
// A step the harness starts for one bot in a conversation several bots share: a goal's next step, a promise held, work
// that ended. It takes its place in the conversation's own line, behind whoever is speaking, as a person's message does.

export interface SharedTurnPorts<Operation extends { cancelled: boolean }> {
  /** The shared conversation a thread is, by the id its turns are run under. */
  room(threadId: string): { id: string } | undefined;
  /** Whether anyone is speaking, or about to, in the conversation. */
  working(roomId: string, threadId: string): boolean;
  begin(roomId: string, threadId: string, botId: string): Operation;
  finish(roomId: string, operation: Operation): void;
  /** The conversation's line: what runs there now, and a way to stand behind it. */
  line: { get(threadId: string): Promise<void> | undefined; set(threadId: string, next: Promise<void>): void };
  speaking(threadId: string): boolean;
  /** Waits for the bot to be free of its other work. */
  wait(operation: Operation, threadId: string, botId: string): Promise<"run" | "skip" | "stop">;
  /** Runs the bot's step with these words added for it. `began` is called once the engine was asked. */
  run(roomId: string, threadId: string, botId: string, text: string, operation: Operation, began: () => void, failed: (why: string) => void): Promise<unknown>;
}

export function createSharedTurns<Operation extends { cancelled: boolean }>(ports: SharedTurnPorts<Operation>) {
  return {
    canStart(_botId: string, threadId: string): boolean {
      const room = ports.room(threadId);
      return Boolean(room) && !ports.working(room!.id, threadId);
    },
    /** Resolves once the engine was asked; rejects, with why, when the step never began. */
    start(botId: string, threadId: string, text: string): Promise<void> {
      const room = ports.room(threadId);
      if (!room) return Promise.reject(new Error("the conversation is gone"));
      const operation = ports.begin(room.id, threadId, botId);
      return new Promise<void>((resolve, reject) => {
        let began = false;
        let why = "the step could not start in the shared conversation";
        const next = (ports.line.get(threadId) ?? Promise.resolve()).then(async () => {
          if (operation.cancelled) { why = "it was stopped before it began"; return; }
          if (ports.speaking(threadId)) { why = "another bot was still speaking"; return; }
          if ((await ports.wait(operation, threadId, botId)) !== "run") { why = "the bot was busy elsewhere"; return; }
          await ports.run(room.id, threadId, botId, text, operation, () => { began = true; resolve(); }, (reason) => { why = reason; });
        });
        const tracked = next.catch((error: unknown) => { why = error instanceof Error ? error.message : String(error); }).finally(() => {
          ports.finish(room.id, operation);
          if (!began) reject(new Error(why));
        });
        ports.line.set(threadId, tracked);
      });
    },
  };
}
