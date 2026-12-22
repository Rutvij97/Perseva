// Copyright (c) 2026 the Perseva authors.
import { unspaced } from "../text/words.ts";
import { fnv, type MemorySource } from "./recall.ts";

/** Relational memory, first stage: the things the bot knows by name, the other names they go by, and how they connect.
 * Each thing is one readable file; the person can open and edit it. Nothing here is hidden state. */
export type ThingKind = "person" | "organisation" | "project" | "product" | "place" | "account" | "document" | "topic";
export const THING_KINDS: readonly ThingKind[] = ["person", "organisation", "project", "product", "place", "account", "document", "topic"];

export interface Relation {
  /** How this thing relates to the other, in a few plain words: "works at", "owns", "reports to". */
  how: string;
  /** The other thing's name. */
  to: string;
  /** When it was said, as a day. */
  on?: string;
}

export interface Thing {
  name: string;
  kind: ThingKind;
  aliases: string[];
  summary: string;
  relations: Relation[];
}

export const THING_FILE_PREFIX = "thing-";
export const ALIASES_MAX = 12;
export const RELATIONS_MAX = 40;
export const SUMMARY_MAX_CHARS = 400;

const clean = (text: string, max = 120) => text.replace(/\s+/g, " ").trim().slice(0, max);
const key = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The file a thing lives in: its name in plain letters, so the person can find it. A memory file's name holds only plain
 * Latin letters and digits, so a name that loses something on the way there (an accent, another script, its end cut for
 * length) also carries a short mark of the whole name: José and Jose are two people and never share a file. `marked`
 * asks for the mark whatever the name. */
export function thingPath(name: string, marked = false): string {
  const folded = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const whole = folded.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const slug = whole.slice(0, 48).replace(/-+$/, "");
  const lossy = marked || slug !== whole || key(name) !== whole.replace(/-/g, " ");
  return `memory/${THING_FILE_PREFIX}${[slug, lossy ? fnv(key(name)) : ""].filter(Boolean).join("-") || "unnamed"}.md`;
}

/** The file each known thing was read from, by its name. */
export function thingFiles(sources: readonly MemorySource[]): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  for (const source of sources) {
    const thing = parseThing(source);
    if (thing && !files.has(key(thing.name))) files.set(key(thing.name), source.id);
  }
  return files;
}

/** Where a thing is written: back to the file it was read from, else to its own name's file, marked when another thing
 * is already kept under that plain name. */
export function thingFile(name: string, files: ReadonlyMap<string, string>): string {
  const plain = thingPath(name);
  return files.get(key(name)) ?? ([...files.values()].includes(plain) ? thingPath(name, true) : plain);
}

export function serializeThing(thing: Thing): string {
  return [
    `# ${thing.name}`,
    `kind: ${thing.kind}`,
    ...(thing.aliases.length ? [`aliases: ${thing.aliases.join(", ")}`] : []),
    ...(thing.summary ? [`summary: ${thing.summary}`] : []),
    ...(thing.relations.length ? ["", "## Relations", ...thing.relations.map((relation) => `- ${relation.how} [[${relation.to}]]${relation.on ? ` (${relation.on})` : ""}`)] : []),
    "",
  ].join("\n");
}

/** Reads a thing back from its file. A file that is not a thing (no kind line) is not one, whatever it is called. */
export function parseThing(source: Pick<MemorySource, "text">): Thing | null {
  const lines = source.text.split("\n");
  const name = /^#\s+(.+)$/.exec(lines.find((line) => line.startsWith("# ")) ?? "")?.[1]?.trim();
  const field = (label: string) => lines.find((line) => line.toLowerCase().startsWith(`${label}:`))?.slice(label.length + 1).trim() ?? "";
  const kind = field("kind") as ThingKind;
  if (!name || !THING_KINDS.includes(kind)) return null;
  const relations: Relation[] = [];
  for (const line of lines) {
    const match = /^\s*[-*]\s+(.*?)\s*\[\[(.+?)\]\](?:\s*\((\d{4}-\d{2}-\d{2})\))?\s*$/.exec(line);
    if (match && match[1]) relations.push({ how: match[1].trim(), to: match[2]!.trim(), ...(match[3] ? { on: match[3] } : {}) });
  }
  return { name, kind, aliases: field("aliases").split(",").map((alias) => alias.trim()).filter(Boolean), summary: field("summary"), relations };
}

export function thingsIn(sources: readonly MemorySource[]): Thing[] {
  return sources.flatMap((source) => parseThing(source) ?? []);
}

export interface ThingInput {
  name: string;
  kind?: ThingKind;
  aliases?: readonly string[];
  summary?: string;
  relates?: readonly { how: string; to: string }[];
}

export type ThingResult = { ok: true; thing: Thing; created: boolean } | { ok: false; message: string };

/** Adds to what is known of a thing, or begins it. Two things are never merged by guess: a name that is another thing's
 * alias is refused, and so is an alias that already belongs to another thing. */
export function rememberThing(known: readonly Thing[], input: ThingInput, today: string): ThingResult {
  const name = clean(input.name, 80);
  if (!name) return { ok: false, message: "A thing needs a name." };
  const existing = known.find((thing) => key(thing.name) === key(name));
  const aliasOf = known.find((thing) => thing !== existing && thing.aliases.some((alias) => key(alias) === key(name)));
  if (!existing && aliasOf) return { ok: false, message: `"${name}" is another name of ${aliasOf.name}. Add to ${aliasOf.name}, or use a name that tells them apart if this is someone or something else.` };
  if (!existing && !input.kind) return { ok: false, message: `Say what kind of thing ${name} is: ${THING_KINDS.join(", ")}.` };
  if (input.kind && !THING_KINDS.includes(input.kind)) return { ok: false, message: `kind is one of ${THING_KINDS.join(", ")}.` };

  const aliases = [...(existing?.aliases ?? [])];
  for (const raw of input.aliases ?? []) {
    const alias = clean(raw, 80);
    if (!alias || key(alias) === key(name) || aliases.some((have) => key(have) === key(alias))) continue;
    const taken = known.find((thing) => thing !== existing && (key(thing.name) === key(alias) || thing.aliases.some((have) => key(have) === key(alias))));
    if (taken) return { ok: false, message: `"${alias}" already names ${taken.name}. One name cannot point at two things; leave it out or pick another.` };
    aliases.push(alias);
  }
  if (aliases.length > ALIASES_MAX) return { ok: false, message: `A thing has at most ${ALIASES_MAX} other names.` };

  const relations = [...(existing?.relations ?? [])];
  for (const raw of input.relates ?? []) {
    const how = clean(raw.how, 60);
    const to = clean(raw.to, 80);
    if (!how || !to) return { ok: false, message: "A relation needs how and to: for example how \"works at\", to \"Northwind\"." };
    if (key(to) === key(name)) return { ok: false, message: "A thing does not relate to itself." };
    if (!relations.some((have) => key(have.how) === key(how) && key(have.to) === key(to))) relations.push({ how, to, on: today });
  }
  if (relations.length > RELATIONS_MAX) return { ok: false, message: `A thing has at most ${RELATIONS_MAX} relations; drop ones that no longer hold by editing its file.` };

  const summary = input.summary !== undefined ? clean(input.summary, SUMMARY_MAX_CHARS) : existing?.summary ?? "";
  return { ok: true, created: !existing, thing: { name: existing?.name ?? name, kind: input.kind ?? existing!.kind, aliases, summary, relations } };
}

/** A name of one or two letters ("IT", "Al") is also an everyday word in lower case, so it counts only as written. A name
 * in a script without spaces is found wherever it is written: nothing marks where a word ends there. */
const wordIn = (text: string, phrase: string) => {
  const wanted = key(phrase);
  if (wanted.length < 2) return false;
  if (unspaced(wanted)) return key(text).includes(wanted);
  if (wanted.length < 3) return new RegExp(`(?<![\\p{L}\\p{N}])${phrase.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(text);
  return ` ${key(text)} `.includes(` ${wanted} `);
};

/** The things a text speaks of, by name or by another name. A name two things share points at neither: it is ambiguous. */
export function mentioned(text: string, things: readonly Thing[]): Thing[] {
  const claims = new Map<string, { owners: Thing[]; written: string[] }>();
  for (const thing of things) {
    for (const name of [thing.name, ...thing.aliases]) {
      const claim = claims.get(key(name)) ?? { owners: [], written: [] };
      if (!claim.owners.includes(thing)) claim.owners.push(thing);
      claim.written.push(name);
      claims.set(key(name), claim);
    }
  }
  const found: Thing[] = [];
  for (const { owners, written } of claims.values()) {
    if (owners.length === 1 && !found.includes(owners[0]!) && written.some((name) => wordIn(text, name))) found.push(owners[0]!);
  }
  return found;
}

/** What a thing is connected to, one step away, in either direction. */
export function connected(thing: Thing, things: readonly Thing[]): { thing: Thing; how: string }[] {
  const out: { thing: Thing; how: string }[] = [];
  const named = (name: string) => things.find((other) => key(other.name) === key(name) || other.aliases.some((alias) => key(alias) === key(name)));
  for (const relation of thing.relations) {
    const other = named(relation.to);
    if (other && other !== thing && !out.some((have) => have.thing === other)) out.push({ thing: other, how: `${thing.name} ${relation.how} ${other.name}` });
  }
  for (const other of things) {
    if (other === thing || out.some((have) => have.thing === other)) continue;
    const back = other.relations.find((relation) => named(relation.to) === thing);
    if (back) out.push({ thing: other, how: `${other.name} ${back.how} ${thing.name}` });
  }
  return out;
}

/** One thing as the turn carries it: who or what it is, its other names, and what it connects to. */
export function thingCard(thing: Thing, things: readonly Thing[]): string {
  const links = connected(thing, things).map((link) => link.how);
  const own = thing.relations.filter((relation) => !links.some((link) => link.includes(relation.how) && link.endsWith(relation.to))).map((relation) => `${thing.name} ${relation.how} ${relation.to}`);
  return [
    `${thing.name} (${thing.kind}${thing.aliases.length ? `; also ${thing.aliases.join(", ")}` : ""})${thing.summary ? `: ${thing.summary}` : ""}`,
    ...[...links, ...own].slice(0, 8).map((line) => `  ${line}.`),
  ].join("\n");
}
