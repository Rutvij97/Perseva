// Copyright (c) 2026 the Perseva authors.
import type { MemorySource } from "../../core/memory/recall.ts";
import { withoutExpired, withoutSuperseded } from "../memory-entries.ts";
import { memoryOverview, readMemoryDoc } from "../memory-store.ts";
import { parseTopicHeader } from "../memory-topics.ts";
import { ARCHIVE_TOPIC, memoryDate } from "../workspace.ts";

/** Topic files read for recall at most, and the most text of them held: the newest come first, so what is current is
 * never crowded out, and a bot that kept a thousand people is still asked about the first of them. */
export const RECALL_MAX_FILES = 1_000;
export const RECALL_MAX_BYTES = 16 * 1024 * 1024;

interface Cached { modifiedAt: number; bytes: number; day: string; source: MemorySource }

const FRONTMATTER = /^((?:\s*\r?\n|#{1,6}[ \t]+[^\r\n]*\r?\n)*)---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

/** A topic file as a source. Its frontmatter names the file and is no note of its own: the title and the other names
 * it gives are what every note in the file is found by, and only the notes are text. A note whose time has passed, or
 * that a later one replaced, is no longer something the bot knows: it is left out, as it is from the notes the bot reads. */
function sourceOf(path: string, name: string, text: string, modifiedAt: number, day: string): MemorySource {
  const header = parseTopicHeader(text);
  const title = header.title || /^#\s+(.+)$/m.exec(text)?.[1]?.trim() || name.replace(/\.md$/i, "").replace(/[-_]+/g, " ");
  const also = [...header.aliases, ...(header.description ? [header.description] : [])];
  const current = withoutSuperseded(withoutExpired(text.replace(FRONTMATTER, "$1"), day).text);
  return { id: path, title, text: current, ...(also.length ? { also } : {}), updatedAt: modifiedAt };
}

/** A bot's memory topic files as sources for recall. The index file is not among them: every turn already carries it,
 * nor is the archive, which holds what was put away. A file is read again only when its size or time changed, or the
 * day did (a note may have run out). A bot with no memory folder has none. `forget` lets go of a bot that is gone. */
export function createMemorySources(read: { overview: typeof memoryOverview; doc: typeof readMemoryDoc; today?: () => string } = { overview: memoryOverview, doc: readMemoryDoc }) {
  const cache = new Map<string, Cached>();
  const mine = (botId: string) => `${botId}:`;
  const sourcesOf = (botId: string): MemorySource[] => {
    let topics: ReturnType<typeof memoryOverview>["topics"];
    try {
      topics = read.overview(botId).topics;
    } catch {
      return [];
    }
    const day = read.today?.() ?? memoryDate();
    const sources: MemorySource[] = [];
    const held = new Set<string>();
    let bytes = 0;
    for (const topic of topics.filter((one) => one.name !== ARCHIVE_TOPIC).slice(0, RECALL_MAX_FILES)) {
      // One file too large for what is left is passed over: the smaller, older ones after it are still recalled.
      if (bytes + topic.bytes > RECALL_MAX_BYTES) continue;
      const key = `${mine(botId)}${topic.path}`;
      let cached = cache.get(key);
      if (!cached || cached.modifiedAt !== topic.modifiedAt || cached.bytes !== topic.bytes || cached.day !== day) {
        try {
          const doc = read.doc(botId, topic.path);
          if (!doc.exists) continue;
          cached = { modifiedAt: topic.modifiedAt, bytes: topic.bytes, day, source: sourceOf(topic.path, topic.name, doc.text, topic.modifiedAt, day) };
          cache.set(key, cached);
        } catch {
          continue;
        }
      }
      // Counted once it is in hand: a file that could not be read takes no room from the ones that can.
      bytes += topic.bytes;
      held.add(key);
      sources.push(cached.source);
    }
    // A file that is gone, or that fell out of what is read, is not kept in memory for nothing.
    for (const key of cache.keys()) if (key.startsWith(mine(botId)) && !held.has(key)) cache.delete(key);
    return sources;
  };
  return Object.assign(sourcesOf, {
    forget(botId: string): void { for (const key of cache.keys()) if (key.startsWith(mine(botId))) cache.delete(key); },
    held: (): number => cache.size,
  });
}

/**
 * The sources of several memories read as one, the first memory's first. A file two of them hold under the same name
 * is given once, as the earlier memory has it: on a team a person's own copy of a thing stands before the team's.
 */
export function layeredSources(read: (id: string) => MemorySource[], ids: readonly string[]): MemorySource[] {
  if (ids.length === 1) return read(ids[0]!);
  const seen = new Set<string>();
  const out: MemorySource[] = [];
  for (const id of ids) {
    for (const source of read(id)) {
      if (seen.has(source.id)) continue;
      seen.add(source.id);
      out.push(source);
    }
  }
  return out;
}
