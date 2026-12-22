// Copyright (c) 2026 the Perseva authors.
import { skillLinks } from "../../core/learning/links.ts";
import type { MemorySource } from "../../core/memory/recall.ts";
import { capturedThings, keepCaptured, statedByPerson, type CapturedThing } from "../../core/memory/thing-capture.ts";
import { serializeThing, thingFile, thingFiles, thingsIn } from "../../core/memory/things.ts";

/**
 * What the host itself writes into a bot's files of people and things, outside any tool call of the bot's: the things
 * a reading of a finished conversation found, and the link from a thing to a skill learned about it. Each is read
 * from and written to the memory of the conversation it came from, which on a team is that person's own layer.
 */
export interface ThingKeeperDeps {
  /** Whether this bot keeps things at all: on the harness, with its memory on and somewhere to write. */
  keeps(botId: string): boolean;
  /** What a turn in this conversation would be given to read. */
  sources(botId: string, threadId: string): MemorySource[];
  /** Writes into the memory a turn in this conversation writes into. */
  write(botId: string, threadId: string, path: string, text: string): void;
  today(): string;
  /** Runs one write; false when it failed, which is logged and never thrown. */
  attempt(what: string, threadId: string, run: () => void): boolean;
}

export function createThingKeeper(deps: ThingKeeperDeps) {
  return {
    /**
     * Keeps the people and things a reading of the person's own conversations says they named, as files in the bot's
     * memory. Only what their words support is kept, what is known is added to and never replaced, and what the
     * naming rules refuse is left out. Returns how many files were written.
     */
    keepCaptured(botId: string, answer: unknown, said: readonly { from: number; threadId: string; person: string }[]): number {
      if (!deps.keeps(botId)) return 0;
      const one = said.length === 1 ? said[0] : undefined;
      const byConversation = new Map<string, CapturedThing[]>();
      for (const thing of capturedThings(answer)) {
        const where = one ?? said.find((conversation) => conversation.from === thing.from);
        const held = where ? statedByPerson(thing, where.person) : null;
        if (held && where) byConversation.set(where.threadId, [...(byConversation.get(where.threadId) ?? []), held]);
      }
      let written = 0;
      // One conversation at a time, each against what is known where it is kept: what one adds, the next one sees.
      for (const [threadId, stated] of byConversation) {
        const sources = deps.sources(botId, threadId), files = thingFiles(sources);
        for (const entry of keepCaptured(thingsIn(sources), stated, deps.today())) {
          if (deps.attempt("keeping a thing the person named", threadId, () => deps.write(botId, threadId, thingFile(entry.thing.name, files), serializeThing(entry.thing)))) written += 1;
        }
      }
      return written;
    },

    /** A skill the bot just learned is added to what it knows of each thing the skill speaks of. Returns how many
     * things were linked. */
    linkSkill(botId: string, threadId: string, name: string, text: string): number {
      if (!deps.keeps(botId)) return 0;
      let written = 0;
      const sources = deps.sources(botId, threadId), files = thingFiles(sources);
      for (const thing of skillLinks(thingsIn(sources), { name, text }, deps.today())) {
        if (deps.attempt("linking a learned skill to a thing", threadId, () => deps.write(botId, threadId, thingFile(thing.name, files), serializeThing(thing)))) written += 1;
      }
      return written;
    },
  };
}
