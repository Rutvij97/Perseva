// "Forget X" reaches every note a bot keeps: MEMORY.md, its topic notes and their archive, and the daily logs, where what
// the bot said about it earlier would otherwise be read back. About me and the department's shared notes are forgotten
// by the caller.
import { join } from "node:path";

import type { AboutMe } from "./about-me.ts";
import { parseMemoryEntries, passageMatcher } from "./memory-entries.ts";
import { clearForgotten, rememberForgotten } from "./profile-learned.ts";
import { isMemorySeed, listMemoryTopics, readMemoryText, removeMemoryTopic, rewriteMemoryLogs, updateMemory, workspaceDir, writeMemoryFile, writeMemoryTopic, type MemoryUpdate, type MemoryUpdateResult } from "./workspace.ts";

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** `text` without each note that mentions the passage: a dated entry judged by its fact, never by its source, and any
 * other line whole. Headings, blank lines and a topic's frontmatter stay. */
export function withoutMentions(text: string, mentions: (text: string) => boolean): { text: string; removed: string[] } {
  const lines = text.split("\n");
  const drop = new Set<number>();
  const entryLines = new Set<number>();
  const removed: string[] = [];
  for (const entry of parseMemoryEntries(text)) {
    for (let line = entry.line; line < entry.end; line += 1) entryLines.add(line);
    // The detail (a code, an address) is often on the lines under the dated one: they are the entry too.
    if (!mentions(entry.body) && !lines.slice(entry.line + 1, entry.end).some((line) => line.trim() !== "" && mentions(line.trim()))) continue;
    for (let line = entry.line; line < entry.end; line += 1) drop.add(line);
    removed.push(entry.body);
  }
  let frontmatter = lines[0]?.trim() === "---";
  lines.forEach((line, index) => {
    if (index > 0 && frontmatter && line.trim() === "---") {
      frontmatter = false;
      return;
    }
    if (frontmatter || entryLines.has(index) || line.trim().startsWith("#")) return;
    const bare = line.replace(BULLET, "").replace(/~~/g, "").trim();
    if (!bare || !mentions(bare)) return;
    drop.add(index);
    removed.push(bare);
  });
  return { text: lines.filter((_, index) => !drop.has(index)).join("\n"), removed };
}

/** Nothing left but the topic's header, headings and blank lines. */
function emptied(text: string): boolean {
  const lines = text.split("\n");
  let frontmatter = lines[0]?.trim() === "---";
  return lines.every((line, index) => {
    if (index > 0 && frontmatter && line.trim() === "---") { frontmatter = false; return true; }
    return frontmatter || !line.trim() || line.trim().startsWith("#");
  });
}

function readNote(botId: string, relative: string): string | null {
  try {
    return readMemoryText(join(workspaceDir(botId), relative));
  } catch {
    return null;
  }
}

/** The facts removed, from MEMORY.md first. Each file is read and rewritten with no await in between. */
export function forgetInNotes(botId: string, mentions: (text: string) => boolean): string[] {
  const removed: string[] = [];
  const index = readNote(botId, "MEMORY.md");
  if (index !== null && !isMemorySeed(index)) {
    const kept = withoutMentions(index, mentions);
    if (kept.removed.length) {
      writeMemoryFile(botId, kept.text);
      removed.push(...kept.removed);
    }
  }
  for (const topic of listMemoryTopics(botId)) {
    const text = readNote(botId, join("memory", topic.name));
    if (text === null) continue;
    const kept = withoutMentions(text, mentions);
    if (!kept.removed.length) continue;
    // A topic with nothing left would still name what was forgotten, in its title and in the list every session reads.
    if (emptied(kept.text)) removeMemoryTopic(botId, topic.name); else writeMemoryTopic(botId, topic.name, kept.text);
    removed.push(...kept.removed);
  }
  rewriteMemoryLogs(botId, (text) => withoutLogLines(text, mentions, removed));
  return removed;
}

const YEAR_OR_DATE = /^(?:19|20)\d{2}(?:-\d{2}){0,2}$/;
const VALUES_KEPT = 6;

/** What a removed note held that would give it away where it is not named: its codes and numbers. */
export function valuesOf(removed: readonly string[]): string[] {
  return [...new Set(removed.flatMap((fact) => fact.match(/[\p{L}\p{N}-]*\p{N}[\p{L}\p{N}-]*/gu) ?? []))]
    .filter((value) => value.replace(/-/g, "").length >= 4 && !YEAR_OR_DATE.test(value)).slice(0, VALUES_KEPT);
}

/** A day's log without the lines that name the passage, or that carry what a removed note held: its codes and numbers
 * of four characters or more. A year or a date is not one, or every line of a day would go with it. */
export function withoutLogLines(text: string, mentions: (text: string) => boolean, removed: readonly string[]): string {
  const values = valuesOf(removed);
  return text.split("\n").filter((line) => !line.trim() || !(mentions(line) || values.some((value) => line.includes(value)))).join("\n");
}

export type BotMemoryResult = MemoryUpdateResult | { ok: true; forgotten: string[]; aboutMe: string[]; team: string[] }
  | { ok: true; preference: "saved" | "known"; person?: string };

/** The longest preference one line of About me holds: one standing wish, not instructions. */
export const PREFERENCE_CHARS = 300;

/** Where a preference saved in this turn goes: the About me of the person whose own words began this work. */
export interface PreferenceTarget {
  /** Their name on a Team Cloud, for the bot's words; none for the one person of a desktop or My Cloud. */
  person?: string;
  /** Adds the line; 0 when it was there already or the person removed it before, "full" when their About me has no room for it. */
  save(text: string): number | "full";
}

/** What the bot's department shares with every bot in it. */
export interface SharedNotes {
  /** Removes each shared note that mentions the passage; the notes removed, as they read. */
  forget(mentions: (text: string) => boolean): string[];
}

/** memory_update from a bot's turn. forget takes the passage in oldText; `aboutMe` is null when this conversation may not
 * change the person's About me, and with it the department's shared notes stay as they are. prefer saves one standing preference into the About me of the person who began this
 * work, which every bot reads, so nothing has to be passed on to each bot; `prefer` is null when no one person began it. */
export function botMemoryUpdate(
  layer: string,
  body: { action?: unknown; text?: unknown; oldText?: unknown; until?: unknown },
  opts: { source: string; aboutMe: Pick<AboutMe, "forget"> | null; prefer?: PreferenceTarget | null; team?: SharedNotes | null },
): BotMemoryResult {
  if (body.action === "prefer") {
    const text = typeof body.text === "string" ? body.text.replace(/\s+/g, " ").trim() : "";
    if (!text || text.length > PREFERENCE_CHARS) {
      return { ok: false, code: "invalid", error: `prefer needs text: the person's preference as one short line, at most ${PREFERENCE_CHARS} characters.` };
    }
    if (!opts.prefer) {
      return { ok: false, code: "invalid", error: "Only work one person began with their own words can save their preference: ask them to say it in their own chat with you." };
    }
    // Said again now, it holds again, even after the person had it forgotten.
    clearForgotten(text, true);
    const saved = opts.prefer.save(text);
    if (saved === "full") return { ok: false, code: "invalid", error: "Their About me is full, so this was not saved. Tell them so: they can shorten it in Settings, then say the preference again." };
    return { ok: true, preference: saved > 0 ? "saved" : "known", ...(opts.prefer.person ? { person: opts.prefer.person } : {}) };
  }
  if (body.action === "forget") {
    const passage = typeof body.oldText === "string" ? body.oldText : "";
    const mentions = passageMatcher(passage);
    if (!mentions) return { ok: false, code: "invalid", error: "forget needs old_text: a few words that name what to forget, at least three letters." };
    const forgotten = forgetInNotes(layer, mentions);
    if (!opts.aboutMe) return { ok: true, forgotten, aboutMe: [], team: [] };
    const aboutMe = opts.aboutMe.forget(layer, mentions);
    const team = opts.team?.forget(mentions) ?? [];
    rememberForgotten(passage, mentions);
    // Its value too, so a line that carries the code without naming it is neither recalled nor learned again.
    for (const value of valuesOf([...forgotten, ...aboutMe])) { const carries = passageMatcher(value); if (carries) rememberForgotten(value, carries); }
    return { ok: true, forgotten, aboutMe, team };
  }
  if (body.action === "append" && typeof body.text === "string") clearForgotten(body.text);
  return updateMemory(layer, { action: body.action, text: body.text, oldText: body.oldText, ...(body.until !== undefined ? { until: body.until } : {}) } as MemoryUpdate, { source: opts.source });
}
