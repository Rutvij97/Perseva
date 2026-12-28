// Copyright (c) 2026 the Perseva authors.

/**
 * What a bot may learn from its own finished work, and on what evidence. A review of a conversation is a model's
 * reading of it; this decides which of its proposals stand. One change at a time, and only on evidence quoted from
 * the conversation itself, because a skill is a rule the bot holds from then on: a wrong one costs every later task.
 */
export type LearningMode = "auto" | "propose" | "off";
export const LEARNING_MODES: readonly LearningMode[] = ["auto", "propose", "off"];
export const DEFAULT_LEARNING_MODE: LearningMode = "auto";

export function learningMode(value: unknown): LearningMode {
  if (value === false) return "off";
  return LEARNING_MODES.includes(value as LearningMode) ? (value as LearningMode) : DEFAULT_LEARNING_MODE;
}

/** The three things a conversation can show that are worth a lasting rule. */
export type EvidenceKind = "correction" | "method" | "wrong_step";
export const EVIDENCE_KINDS: readonly EvidenceKind[] = ["correction", "method", "wrong_step"];

export interface Evidence {
  kind: EvidenceKind;
  /** Words copied from the conversation that show it. */
  quote: string;
}

/**
 * What a bot learns is kept in two places, because the two kinds are used differently. "working" is how it works for
 * this person whatever the subject (the order it does things in, what it checks, how a result should look and read):
 * it holds for every task, so it lives in one short skill that rides in every prompt. "subject" is know-how for one
 * kind of work (its tools, steps and pitfalls): it lives in the skill for that work and is read when that work comes up.
 * A subject rule in the always-read skill costs every task; a working rule buried in one subject's skill is missed by the rest.
 */
export type LessonKind = "working" | "subject";
export const LESSON_KINDS: readonly LessonKind[] = ["working", "subject"];
/** The one skill that holds every "working" lesson. */
export const WORKING_SKILL = "how-i-work";
export const WORKING_SKILL_MAX_CHARS = 2_500;

export function readLessonKind(raw: unknown): LessonKind | null {
  return typeof raw === "string" && LESSON_KINDS.includes(raw.trim().toLowerCase() as LessonKind) ? (raw.trim().toLowerCase() as LessonKind) : null;
}

export const EVIDENCE_QUOTE_MIN_CHARS = 12;
export const EVIDENCE_QUOTE_MAX_CHARS = 400;
export const CHANGES_PER_REVIEW = 1;

/** Added to what a reviewer is asked, for a bot whose learning is held to this policy. */
export const LEARNING_RULES = [
  "For this assistant these rules come before everything above:",
  `- At most ${CHANGES_PER_REVIEW} change. Pick the one lesson that will matter most often.`,
  "- A change needs evidence from the conversation, one of three kinds:",
  '  "correction": the Person corrected how the assistant did the work (its method, order, format, tone or length).',
  '  "method": a way of doing the work that was not obvious and that worked after other attempts failed.',
  '  "wrong_step": a learned skill that was followed had a step that was wrong or missing.',
  `- Give it as "evidence": {"kind": "...", "quote": "..."} inside the change. The quote is ${EVIDENCE_QUOTE_MIN_CHARS} or more characters copied exactly from the conversation above: for a correction, from a line that begins "Person:". A change with no such quote is thrown away.`,
  `- Give "kind". "working": how the assistant works whatever the subject (order of work, what to check, how a result should read). It goes only in the skill ${WORKING_SKILL}, only on "correction" evidence: create it if missing, keep it under ${WORKING_SKILL_MAX_CHARS} characters, one rule a line, naming no subject or tool.`,
  `  "subject": know-how for one kind of work. It goes in that work's skill, never in ${WORKING_SKILL}.`,
  "- A smooth conversation, a one-off task, a failure that was never resolved or a fact about the Person is not evidence. Then answer with no changes; that is the right answer more often than not.",
].join("\n");

const plain = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();

/** The evidence a proposed change carries, or null when it carries none that can be checked. */
export function readEvidence(raw: unknown): Evidence | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { kind, quote } = raw as { kind?: unknown; quote?: unknown };
  if (typeof kind !== "string" || !EVIDENCE_KINDS.includes(kind as EvidenceKind) || typeof quote !== "string") return null;
  const words = quote.replace(/\s+/g, " ").trim();
  if (words.length < EVIDENCE_QUOTE_MIN_CHARS || words.length > EVIDENCE_QUOTE_MAX_CHARS) return null;
  return { kind: kind as EvidenceKind, quote: words };
}

export interface Conversation {
  /** Each thing the person wrote, whole. */
  person: readonly string[];
  /** Everything a reviewer was shown of the conversation. */
  shown: string;
}

/** Whether the conversation really holds the quoted words: the person's own for a correction, anyone's otherwise. */
export function supported(evidence: Evidence, conversation: Conversation): boolean {
  const quote = plain(evidence.quote);
  if (evidence.kind === "correction") return conversation.person.some((said) => plain(said).includes(quote));
  return plain(conversation.shown).includes(quote) || conversation.person.some((said) => plain(said).includes(quote));
}

/** A proposed skill text that carries something that must never be kept in one. */
const SECRET = /(?:\bsk-[A-Za-z0-9_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:password|passwd|api[_-]?key|secret|token)\s*[:=]\s*["']?[^\s"']{8,})/i;
/** A spoken secret ("the password is Tr1ckY!", "PIN: 4821"): the word, then a value no ordinary sentence has there. */
const SAID = /\b(?:password|passwd|passphrase|passcode)\s+(?:is|was|=)\s+["']?(?=\S*[\d!@#$%^&*])\S{6,}|\b(?:pin|cvv|cvc|cvv2|otp|security code|passcode)\b\s*(?:is|[:=])\s*["']?\d{3,8}\b/i;
const CARD_RUN = /(?<![\d.])\d(?:[ -]?\d){12,18}(?![\d.])/g;
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g;

/** The check every payment card number passes, so a phone number or an order id of the same length is not one. */
function luhn(digits: string): boolean {
  let sum = 0;
  for (let at = digits.length - 1, double = false; at >= 0; at -= 1, double = !double) {
    const digit = digits.charCodeAt(at) - 48;
    sum += double ? (digit > 4 ? digit * 2 - 9 : digit * 2) : digit;
  }
  return sum % 10 === 0 && !/^(\d)\1+$/.test(digits);
}

/** A bank account number in the international form, by its own check digits. */
function iban(found: string): boolean {
  const plain = found.replace(/ /g, "");
  if (plain.length < 15 || plain.length > 34) return false;
  let rest = 0;
  for (const char of plain.slice(4) + plain.slice(0, 4)) {
    const code = char.charCodeAt(0);
    for (const digit of String(code >= 65 ? code - 55 : code - 48)) rest = (rest * 10 + digit.charCodeAt(0) - 48) % 97;
  }
  return rest === 1;
}

/** A credential, a password said in words, a payment card or a bank account number: nothing a skill may carry. */
export const holdsSecret = (text: string): boolean => SECRET.test(text) || SAID.test(text)
  || (text.match(CARD_RUN) ?? []).some((run) => luhn(run.replace(/[ -]/g, "")))
  || (text.match(IBAN) ?? []).some(iban);

export interface Proposed {
  name: string;
  skillMd: string;
  evidence?: Evidence;
  kind?: LessonKind;
}

export type Refusal = "no-evidence" | "not-in-conversation" | "secret" | "over-the-limit" | "no-kind" | "wrong-place" | "too-long";

/** Why a change is not in the place its kind belongs, or null when it is. */
export function misplaced(change: Proposed): Extract<Refusal, "no-kind" | "wrong-place" | "too-long"> | null {
  if (!change.kind) return "no-kind";
  if ((change.kind === "working") !== (change.name === WORKING_SKILL)) return "wrong-place";
  return change.kind === "working" && change.skillMd.length > WORKING_SKILL_MAX_CHARS ? "too-long" : null;
}

/**
 * The changes that stand, in the order proposed, and why each other one does not. A wrong-step change must update a
 * skill, since there is no step to mend in a skill that does not exist yet. `credential`: the host's own check for a
 * credential's shape, on top of the few written here, so a skill is held to the same list everything else is masked with.
 */
export function admit<T extends Proposed & { action: "create" | "update" }>(changes: readonly T[], conversation: Conversation, credential: (text: string) => boolean = () => false): { kept: T[]; refused: { change: T; why: Refusal }[] } {
  const kept: T[] = [];
  const refused: { change: T; why: Refusal }[] = [];
  for (const change of changes) {
    const evidence = change.evidence;
    // A working lesson rides in every prompt, so it stands only on the person's own words: a correction.
    if (!evidence || (evidence.kind === "wrong_step" && change.action !== "update") || (change.kind === "working" && evidence.kind !== "correction")) refused.push({ change, why: "no-evidence" });
    else if (!supported(evidence, conversation)) refused.push({ change, why: "not-in-conversation" });
    else if (misplaced(change)) refused.push({ change, why: misplaced(change)! });
    else if ([change.name, change.skillMd].some((text) => holdsSecret(text) || credential(text))) refused.push({ change, why: "secret" });
    else if (kept.length >= CHANGES_PER_REVIEW) refused.push({ change, why: "over-the-limit" });
    else kept.push(change);
  }
  return { kept, refused };
}

export const UNUSED_SKILL_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;

export interface SkillUse {
  /** When the bot learned it, in milliseconds. */
  learnedAt: number;
  /** When a turn of the bot's last loaded it. */
  usedAt?: number;
}

/** Whether a learned skill has gone unused long enough to be put away. */
export function unused(use: SkillUse, now: number, days = UNUSED_SKILL_DAYS): boolean {
  return now - Math.max(use.learnedAt, use.usedAt ?? 0) >= days * DAY_MS;
}
