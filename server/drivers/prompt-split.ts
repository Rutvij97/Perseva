// The stable/volatile system-prompt split: the stable half stays byte-identical for a provider's
// cached prefix; a changed volatile half rides inside the turn that changed it.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../config.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { SendTurnInput } from "../contracts.ts";
import { TURN_CLOCK_LEAD } from "../turn-clock.ts";

export interface PromptHalves {
  stable: string | null;
  volatile: string;
}

export function promptHalves(
  turn: Pick<SendTurnInput, "system" | "systemStable" | "systemVolatile">,
): PromptHalves {
  const { systemStable, systemVolatile } = turn;
  if (typeof systemStable !== "string" || typeof systemVolatile !== "string") {
    return { stable: null, volatile: "" };
  }
  return { stable: systemStable, volatile: systemVolatile };
}

export const VOLATILE_CONTEXT_NOTE_PREFIX =
  "Context from Perseva updated since this conversation started; it replaces any earlier copy:";

export const VOLATILE_CONTEXT_CLEARED_NOTE =
  "The Perseva context notes from earlier in this conversation have been cleared; the standing instructions still apply.";

export function volatileContextNote(volatile: string, hadVolatile: boolean): string {
  const text = volatile.trim();
  if (text) return VOLATILE_CONTEXT_NOTE_PREFIX + "\n\n" + text;
  return hadVolatile ? VOLATILE_CONTEXT_CLEARED_NOTE : "";
}

export function withContextNote(note: string, text: string): string {
  if (!note) return text;
  return text ? note + "\n\n" + text : note;
}

export interface PromptSplitReceipt {
  stable: string;
  volatile: string;
  /** Each section's own fingerprint by `sectionKey`, so a change to one is sent as that one. Absent in a receipt written
   * before sections were tracked: such a session is told of a change the old way, a half at a time. */
  sections?: Record<string, string>;
  turnsSinceFull?: number;
  lastUsed?: number;
  peakUsed?: number;
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

const EMPTY_FINGERPRINT = digest("");

export function promptSplitFingerprints(stable: string, volatile: string): PromptSplitReceipt {
  return { stable: digest(stable), volatile: digest(volatile) };
}

/** A half as the sections it was composed from: each opens at a line of one "#" and a space (core/context/prompt.ts
 * renders them so), and whatever comes before the first is a section of its own. Two sections under one heading are
 * told apart by their order. */
function sectionsOf(half: "s" | "v", text: string): Array<{ key: string; text: string }> {
  const seen = new Map<string, number>();
  return text.split(/^(?=# )/m).filter((part) => part.trim()).map((part) => {
    const heading = part.startsWith("# ") ? part.slice(0, part.indexOf("\n") === -1 ? undefined : part.indexOf("\n")).trim() : "";
    const nth = (seen.get(heading) ?? 0) + 1;
    seen.set(heading, nth);
    return { key: `${half}:${heading}${nth > 1 ? `#${nth}` : ""}`, text: part.trim() };
  });
}

const sectionDigests = (sections: ReadonlyArray<{ key: string; text: string }>) =>
  Object.fromEntries(sections.map((section) => [section.key, digest(section.text).slice(0, 16)]));

export const CHANGED_SECTIONS_NOTE_PREFIX =
  "Parts of your instructions from Perseva changed since this conversation started. Each part below replaces its earlier copy; every other part still stands:";
export const GONE_SECTIONS_LEAD = "These parts no longer apply and their earlier copies are void:";
/** Past this share of the standing half, saying each changed part costs more than saying it all again. */
const WHOLE_PROMPT_SHARE = 0.5;
/** Parts whose every sending adds to the ones before it. */
const ADDING_PARTS: ReadonlySet<string> = new Set(["# Recalled from memory"]);

const headingOf = (key: string) => key.slice(2).replace(/#\d+$/, "");
/** The headed parts of the changing half that were held and are in it no longer, by heading. */
const partsGone = (before: Readonly<Record<string, string>>, now: Readonly<Record<string, string>>) =>
  Object.keys(before).filter((key) => key.startsWith("v:# ") && before[key] && !(key in now)).map(headingOf);

export interface VolatileUpdate {
  /** The changing half's parts as the session holds them once this is sent. */
  sections: Record<string, string>;
  /** What to tell the session, or null when it holds every part as it is. `whole`: all of the half, which is empty when
   * nothing of it is left. Otherwise only the parts that changed, and the names of the ones that went. */
  say: { whole: boolean; text: string } | null;
}

/**
 * The changing half for a session that keeps its history, against the parts it was last sent (`sent`; null when it was
 * sent none, or no longer holds them). One changed part is said as that part: said whole, every change of a line would
 * add the half to the history again, and each later call would read all the copies. A part that only ever adds is not
 * withdrawn by being absent, so the half is never said whole over one the session still holds.
 */
export function volatileUpdate(volatile: string, sent: Readonly<Record<string, string>> | null, whole = false): VolatileUpdate {
  const parts = sectionsOf("v", volatile), sections = sectionDigests(parts), text = volatile.trim();
  if (sent === null || whole) return { sections, say: text || (sent !== null && Object.values(sent).some(Boolean)) ? { whole: true, text } : null };
  const changed = parts.filter((part) => sent[part.key] !== sections[part.key]);
  const lost = Object.keys(sent).filter((key) => sent[key] && !(key in sections)), adds = lost.filter((key) => ADDING_PARTS.has(headingOf(key)));
  if (!changed.length && lost.length === adds.length) return { sections, say: null };
  if (changed.length === parts.length && !adds.length) return { sections, say: { whole: true, text } };
  const gone = partsGone(sent, sections).filter((heading) => !ADDING_PARTS.has(heading));
  const said = [...changed.map((part) => part.text), ...(gone.length ? [`${GONE_SECTIONS_LEAD} ${gone.join("; ")}.`] : [])].join("\n\n");
  return { sections, say: said ? { whole: false, text: said } : null };
}

/** The parts a sent note carried, by digest ("" for one it withdrew); `whole` when it carried all of them. A driver that
 * replays its own notes reads what the model holds back from the ones still replayed, never from what it once sent. */
export interface CarriedParts { whole: boolean; parts: Record<string, string> }

export function carriedParts(update: VolatileUpdate, held: Readonly<Record<string, string>> | null): CarriedParts {
  if (update.say?.whole !== false) return { whole: true, parts: update.sections };
  return { whole: false, parts: {
    ...Object.fromEntries(Object.keys(held ?? {}).filter((key) => !(key in update.sections)).map((key) => [key, ""])),
    ...Object.fromEntries(Object.entries(update.sections).filter(([key, value]) => held?.[key] !== value)),
  } };
}

export const heldAfter = (held: Readonly<Record<string, string>> | null, carried: CarriedParts): Record<string, string> =>
  carried.whole ? { ...carried.parts } : { ...held, ...carried.parts };

/** The update in the words a driver without its own convention puts before the message. */
export function volatileUpdateNote(say: VolatileUpdate["say"], hadVolatile: boolean): string {
  if (!say) return "";
  return say.whole ? volatileContextNote(say.text, hadVolatile) : CHANGED_SECTIONS_NOTE_PREFIX + "\n\n" + say.text;
}

const receiptPath = (scope: string, key: string) =>
  join(DATA_DIR, "prompt-split", digest(JSON.stringify([scope, key])) + ".json");

export function readPromptSplitReceipt(scope: string, key: string): PromptSplitReceipt | null {
  try {
    const raw = JSON.parse(readFileSync(receiptPath(scope, key), "utf8")) as unknown;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const record = raw as { stable?: unknown; volatile?: unknown; turnsSinceFull?: unknown; lastUsed?: unknown; peakUsed?: unknown };
      if (typeof record.stable === "string" && typeof record.volatile === "string") {
        const sections = (raw as { sections?: unknown }).sections;
        return {
          stable: record.stable,
          volatile: record.volatile,
          ...(sections && typeof sections === "object" && !Array.isArray(sections) && Object.values(sections).every((value) => typeof value === "string")
            ? { sections: sections as Record<string, string> } : {}),
          ...(typeof record.turnsSinceFull === "number" ? { turnsSinceFull: record.turnsSinceFull } : {}),
          ...(typeof record.lastUsed === "number" && record.lastUsed > 0 ? { lastUsed: record.lastUsed } : {}),
          ...(typeof record.peakUsed === "number" && record.peakUsed > 0 ? { peakUsed: record.peakUsed } : {}),
        };
      }
    }
  } catch {}
  return null;
}

export function writePromptSplitReceipt(scope: string, key: string, receipt: PromptSplitReceipt): void {
  mkdirSync(join(DATA_DIR, "prompt-split"), { recursive: true });
  writeFileAtomic(receiptPath(scope, key), JSON.stringify(receipt), { mode: 0o600 });
}

export function deletePromptSplitReceipt(scope: string, key: string): void {
  try {
    rmSync(receiptPath(scope, key));
  } catch {}
}

/** reAnchorAfterTurns re-sends the full prompt after that many bare turns, for history rewrites no event reports. */
export function splitSessionPrompt(
  stable: string,
  volatile: string,
  previous: PromptSplitReceipt | null,
  fullSystem: string | undefined,
  text: string,
  perTurnVolatile = false,
  reAnchorAfterTurns = 0,
): { text: string; receipt: PromptSplitReceipt } {
  const standing = sectionsOf("s", stable), changing = sectionsOf("v", volatile);
  const fingerprints = { ...promptSplitFingerprints(stable, volatile), sections: sectionDigests([...standing, ...changing]) };
  const turnsSinceFull = typeof previous?.turnsSinceFull === "number" ? previous.turnsSinceFull : 0;
  const reAnchor = reAnchorAfterTurns > 0 && previous !== null && turnsSinceFull >= reAnchorAfterTurns;
  const whole = { text: fullSystem ? fullSystem + "\n\n" + text : text, receipt: { ...fingerprints, turnsSinceFull: 0 } };
  if (previous === null || reAnchor) return whole;
  const bare = { ...fingerprints, turnsSinceFull: turnsSinceFull + 1 };
  const before = previous.sections;
  const differs = (section: { key: string; text: string }) => before?.[section.key] !== fingerprints.sections[section.key];
  const standingChanged = previous.stable === fingerprints.stable ? [] : standing.filter(differs);
  if (previous.stable !== fingerprints.stable) {
    // A session whose receipt names no sections, or a prompt that changed nearly everywhere, is given all of it again.
    const changedBytes = standingChanged.reduce((bytes, section) => bytes + section.text.length, 0);
    const dropped = Object.keys(before ?? {}).some((key) => key.startsWith("s:") && !(key in fingerprints.sections));
    if (!before || dropped || changedBytes > stable.length * WHOLE_PROMPT_SHARE) return whole;
  }
  const changingChanged = !before || perTurnVolatile ? changing : changing.filter(differs);
  // The whole volatile half, said the way it always was: nothing standing changed and every part of it did, or it emptied.
  if (!standingChanged.length && (changingChanged.length === changing.length || !changing.length)) {
    const note = previous.volatile === fingerprints.volatile && !perTurnVolatile
      ? ""
      : volatileContextNote(volatile, previous.volatile !== EMPTY_FINGERPRINT);
    return { text: withContextNote(note, text), receipt: bare };
  }
  // A part that only ever adds (what was recalled for a message) is not withdrawn by being absent this turn.
  const gone = partsGone(before ?? {}, fingerprints.sections).filter((heading) => !ADDING_PARTS.has(heading));
  const parts = [...standingChanged, ...changingChanged].map((section) => section.text);
  if (gone.length) parts.push(`${GONE_SECTIONS_LEAD} ${gone.join("; ")}.`);
  return { text: withContextNote(parts.length ? CHANGED_SECTIONS_NOTE_PREFIX + "\n\n" + parts.join("\n\n") : "", text), receipt: bare };
}

/** The volatile half as a reminder in a Claude turn, by the CLI's own out-of-band convention: on a
 * live session when it changed, and in a new process's first message (`launch`), so the launched
 * system prompt is the stable half alone and a relaunch keeps a prefix the provider already cached.
 * The note and the message are two blocks of one user message, as the CLI sends its own reminders:
 * in one block, a short message after a long note was read as one more line of the note, and the
 * model answered as if nothing had been asked. For the same reason the line that says when the
 * message was sent rides at the end of the note. */
export function volatileNoteBlocks(text: string, say: NonNullable<VolatileUpdate["say"]>, launch = false): string[] {
  const body = !say.whole
    ? `${CHANGED_SECTIONS_NOTE_PREFIX}\n\n${say.text}`
    : !say.text
      ? "The notes that were in your instructions when this session started have been cleared."
      : launch
        ? `This part of your instructions changes from turn to turn, so it arrives here instead of in the system prompt. It replaces any earlier copy:\n\n${say.text}`
        : `This part of your instructions changed since this session started. It replaces the earlier copy:\n\n${say.text}`;
  const clockEnds = text.startsWith(TURN_CLOCK_LEAD) ? text.indexOf("\n\n") : -1;
  const [clock, message] = clockEnds < 0 ? ["", text] : [text.slice(0, clockEnds), text.slice(clockEnds + 2)];
  const note = `<system-reminder>\n${body}${clock ? `\n\n${clock}` : ""}\n</system-reminder>`;
  return message ? [note, message] : [note];
}
