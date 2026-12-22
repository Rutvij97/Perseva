// A message sent while the bot works is steered into the running turn or waits in the queue, and the engine reads a
// steered message only once the tool call it is in returns. Nothing stops that step by itself. The person can ask for
// their message to be read now: the step it waits behind is then stopped, work the bot handed to others is left
// running, and the message runs next. A turn that itself waits on the person (a question, a sign-in) or on a computer
// is never stopped this way.
import type { RuntimeEvent } from "../contracts.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";

/** A message that waits on the running turn. */
export interface WaitingMessage {
  /** Steered into the turn, so stopping the turn would drop it: this queues it again, ahead of the queue, with `note`
   * (what was stopped, for the model; on the newest one only) after the person's words. Absent when it already waits in
   * the queue. */
  requeue?(note?: string): void;
}

export interface ReadNowDeps {
  /** Stops the thread's running turn, leaving work it handed to others running; `line` is the plain sentence the
   * person sees for it. */
  stop(threadId: string, line: string): Promise<unknown>;
  /** A turn that waits on the person or on a computer: asking for a message to be read now does not stop it. */
  held?(threadId: string): boolean;
  now?(): number;
}

interface RunningTool {
  at: number;
  /** The tool and, for a shell call, its command, as the engine described it. */
  label: string;
}

interface Watch {
  tools: Map<string, RunningTool>;
  waits: WaitingMessage[];
  /** A tool call returned since the newest waiting message, so the engine's next step has read it. */
  read: boolean;
  acted: boolean;
}

/** "45 s", "9 min". */
export function ranFor(ms: number): string {
  return ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`;
}

export function stoppedLine(ms: number, language?: string): string {
  return ms < 90_000
    ? serverLine(language, "server.personFirst.stoppedSeconds", { seconds: Math.max(1, Math.round(ms / 1000)) })
    : serverLine(language, "server.personFirst.stoppedMinutes", { minutes: Math.round(ms / 60_000) });
}

/** What the model is told after the person's words, in the turn that answers them. */
export function sentNowNote(label: string, ms: number): string {
  return `[Perseva: the person asked for this message to be read now, so your step ${JSON.stringify(label)} was stopped after ${ranFor(ms)}. Answer this first. Work you handed to others was not stopped. If that step still matters, check what it left behind before you run it again.]`;
}

/** What became of the person's request that their waiting message be read now. */
export type SendNowOutcome = "stopped" | "read" | "no-step" | "held";

function toolLabel(event: Extract<RuntimeEvent, { type: "item.started" }>): string {
  const title = (event.title ?? "tool").trim() || "tool";
  const summary = event.summary?.replace(/\s+/g, " ").trim();
  return summary ? `${title}: ${summary}` : title;
}

export function createReadNow(deps: ReadNowDeps) {
  const now = deps.now ?? Date.now;
  const watches = new Map<string, Watch>();

  const watchOf = (threadId: string): Watch => {
    let watch = watches.get(threadId);
    if (!watch) watches.set(threadId, (watch = { tools: new Map(), waits: [], read: false, acted: false }));
    return watch;
  };

  const oldestTool = (watch: Watch): RunningTool | null => {
    let oldest: RunningTool | null = null;
    for (const tool of watch.tools.values()) if (!oldest || tool.at < oldest.at) oldest = tool;
    return oldest;
  };

  const answered = (threadId: string) => {
    const watch = watches.get(threadId);
    if (watch?.read) watch.waits = [];
  };

  return {
    /** A message is waiting on this thread's running turn. */
    wait(threadId: string, wait: WaitingMessage): void {
      const watch = watchOf(threadId);
      watch.waits.push(wait);
      watch.read = false;
    },

    /** The person asked for their waiting message to be read now: the step it waits behind is stopped and the message
     * runs next. Nothing is stopped once the engine has the message, or while the turn itself waits on the person. */
    now(threadId: string): SendNowOutcome {
      const watch = watches.get(threadId);
      if (!watch || watch.acted || watch.read || watch.waits.length === 0) return "read";
      const oldest = oldestTool(watch);
      if (!oldest) return "no-step";
      if (deps.held?.(threadId)) return "held";
      watch.acted = true;
      const ran = now() - oldest.at;
      const waits = watch.waits.splice(0);
      const noted = waits.findLast((wait) => wait.requeue);
      for (const wait of waits) wait.requeue?.(wait === noted ? sentNowNote(oldest.label, ran) : undefined);
      void Promise.resolve().then(() => deps.stop(threadId, stoppedLine(ran, conversationLanguage(threadId)))).catch(() => {});
      return "stopped";
    },

    /** Whether a message waits behind a step that is still running. */
    unread(threadId: string): boolean {
      const watch = watches.get(threadId);
      return Boolean(watch && !watch.acted && !watch.read && watch.waits.length > 0 && watch.tools.size > 0);
    },

    onEvent(event: RuntimeEvent): void {
      const { threadId } = event;
      switch (event.type) {
        case "turn.started":
        case "turn.completed":
          watches.delete(threadId);
          return;
        case "item.started":
          if (event.itemType !== "tool" || !event.itemId) return;
          watchOf(threadId).tools.set(event.itemId, { at: now(), label: toolLabel(event) });
          return;
        case "item.completed": {
          if (event.itemType === "assistant_text") {
            if (!event.synthetic) answered(threadId);
            return;
          }
          const watch = watches.get(threadId);
          if (event.itemType !== "tool" || !watch) return;
          if (event.itemId) watch.tools.delete(event.itemId);
          watch.read = true;
          return;
        }
        case "content.delta":
          if (event.streamKind === "assistant_text" && !event.synthetic && event.delta.trim()) answered(threadId);
          return;
      }
    },

    forget: (threadId: string): void => void watches.delete(threadId),
  };
}
