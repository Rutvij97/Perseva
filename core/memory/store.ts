// Copyright (c) 2026 the Perseva authors.
import type { FsPort } from "../ports.ts";
import { readState } from "../state-file.ts";
import { emptyShortTerm, type Note, type ShortTerm } from "./short-term.ts";

const VERSION = 1;

export interface ShortTermStore {
  /** The conversation's short-term set; an empty one when nothing was kept yet. */
  get(conversationId: string, now: number): ShortTerm;
  save(memory: ShortTerm): void;
  /** Notes that left the set are appended here, one per line, so nothing the bot chose to keep is ever only deleted. */
  archive(conversationId: string, notes: readonly Note[], kind: "decision" | "state"): void;
  /** Lets go of what is held in memory for the conversations named. Their folders are the host's to remove. */
  forget(gone: (conversationId: string) => boolean): void;
}

/** `dir` holds one folder per conversation. Conversation ids are the host's own; it never passes one it did not make. */
export function openShortTermStore(fs: FsPort, dir: string): ShortTermStore {
  const cache = new Map<string, ShortTerm>();
  const path = (conversationId: string, file: string) => {
    // The id becomes a folder name, so it may hold nothing that could leave the folder.
    if (!/^[\w-]{1,128}$/.test(conversationId)) throw new Error("not a conversation id");
    return `${dir}/${conversationId}/${file}`;
  };

  function read(conversationId: string): ShortTerm | undefined {
    return readState(fs, path(conversationId, "short-term.json"), (data) => {
      const file = data as { version?: number; memory?: ShortTerm } | null;
      const memory = file?.memory;
      return file?.version === VERSION && memory && memory.conversationId === conversationId && Array.isArray(memory.decisions) ? memory : undefined;
    });
  }

  return {
    get(conversationId, now) {
      let memory = cache.get(conversationId);
      if (!memory) {
        memory = read(conversationId) ?? emptyShortTerm(conversationId, now);
        cache.set(conversationId, memory);
      }
      return memory;
    },
    save(memory) {
      fs.writeAtomic(path(memory.conversationId, "short-term.json"), JSON.stringify({ version: VERSION, memory }));
      cache.set(memory.conversationId, memory);
    },
    archive(conversationId, notes, kind) {
      if (!notes.length) return;
      fs.appendText(path(conversationId, "notes-archive.ndjson"), notes.map((note) => JSON.stringify({ kind, ...note }) + "\n").join(""));
    },
    forget(gone) {
      for (const id of cache.keys()) if (gone(id)) cache.delete(id);
    },
  };
}
