// Copyright (c) 2026 the Perseva authors.
import type { RuntimeEvent } from "../shared/runtime-events.ts";
import { redactSecretsInText, scrubHeldSecrets, withoutPartialHeldSecret } from "./redact.ts";

export type TextDelta = Extract<RuntimeEvent, { type: "content.delta" }>;

type Stream = Pick<TextDelta, "provider" | "providerInstanceId" | "turnId" | "itemId" | "streamKind" | "synthetic">;

export function sameStream(a: Stream, b: Stream): boolean {
  return a.provider === b.provider && a.providerInstanceId === b.providerInstanceId && a.turnId === b.turnId &&
    a.itemId === b.itemId && a.streamKind === b.streamKind && a.synthetic === b.synthetic;
}

/** How much of the line before a piece is read again with it: `Bearer ` or `password: ` there names the secret after it. */
const CONTEXT_CHARS = 256;
/** The longest ending kept back. A private key block is under half of it; text that runs longer with no space flows on. */
const HELD_MAX = 8_192;
const KEY_BLOCK_BEGUN = /-----BEGIN[A-Z ]*-{0,5}$/;
const KEY_BLOCK_OPEN = /-----BEGIN [A-Z ]*PRIVATE KEY-----/g;
const KEY_BLOCK_CLOSE = /-----END [A-Z ]*PRIVATE KEY-----/;
/** Longer than a closing line: what is kept of a withheld key block's body, where that line may have begun. */
const KEY_CLOSE_KEPT = 64;

/** Where the body of a private key block begins whose last line has not come, or -1. */
function unfinishedKeyBody(text: string): number {
  let body = -1;
  for (const open of text.matchAll(KEY_BLOCK_OPEN)) {
    const after = open.index + open[0].length;
    if (!KEY_BLOCK_CLOSE.test(text.slice(after))) { body = after; break; }
  }
  return body;
}

/** Where the ending of `text` begins that more text may still turn into a secret: all before it can be masked and shown now. */
export function unsettledStart(text: string): number {
  // A key, token or password is one run of visible ASCII, and only what follows the run says where it ends.
  let cut = text.length;
  while (cut > 0 && text.charCodeAt(cut - 1) > 0x20 && text.charCodeAt(cut - 1) < 0x7f) cut--;
  // A private key block is masked only whole: from its first line until its last line has come.
  const begun = KEY_BLOCK_BEGUN.exec(text);
  if (begun) cut = Math.min(cut, begun.index);
  for (const open of text.matchAll(KEY_BLOCK_OPEN)) {
    const body = open.index + open[0].length, close = KEY_BLOCK_CLOSE.exec(text.slice(body));
    // Its last line is whole only once it is behind the cut: a last line still waiting would let the body go unmasked.
    if (close && body + close.index + close[0].length <= cut) continue;
    cut = Math.min(cut, open.index);
    break;
  }
  cut = Math.min(cut, withoutPartialHeldSecret(text).length);
  // A held secret of several words is masked only whole too: the cut steps back to the word it begins with.
  const masked = scrubHeldSecrets(text);
  if (masked !== text) {
    while (cut > 0 && scrubHeldSecrets(text.slice(0, cut)) + scrubHeldSecrets(text.slice(cut)) !== masked) {
      do cut--; while (cut > 0 && text.charCodeAt(cut - 1) > 0x20);
    }
  }
  return text.length - cut > HELD_MAX ? text.length : cut;
}

/** `piece` masked as it reads after `context`, the line it continues. */
function inPlace(context: string, piece: string): string {
  const before = redactSecretsInText(context);
  const whole = redactSecretsInText(context + piece);
  return whole.startsWith(before) ? whole.slice(before.length) : redactSecretsInText(piece);
}

const lineSoFar = (text: string) => text.slice(text.lastIndexOf("\n") + 1).slice(-CONTEXT_CHARS);

function shown(event: TextDelta, delta: string, eventId = event.eventId): TextDelta {
  // The provider's own message holds this text unmasked.
  const { raw: _raw, ...rest } = event;
  return { ...rest, eventId, delta };
}

/**
 * Streamed text as it may leave the server. A secret arrives in pieces, and a piece masked alone shows it: so each
 * conversation's text is masked as it reads in its line, and an ending that may be the first part of a secret waits
 * for the text that settles it, or for anything else to happen on the conversation.
 */
export class LiveTextGate {
  private open = new Map<string, { event: TextDelta; context: string; tail: string }>();
  /** Each conversation's streams that are inside a private key block whose last line has not come, with the ending of
   * what was kept back, where that line may have begun. Nothing of the block's body is shown, whatever else happens on
   * the conversation meanwhile: text flushed at another event is not text that ended. */
  private withheld = new Map<string, Array<{ stream: Stream; tail: string }>>();

  /** Marks `event`'s stream as inside a key block with this ending of its body kept, or with `tail` undefined as out of it again. */
  private mark(event: TextDelta, tail: string | undefined): void {
    const { provider, providerInstanceId, turnId, itemId, streamKind, synthetic } = event;
    const others = (this.withheld.get(event.threadId) ?? []).filter((one) => !sameStream(one.stream, event));
    const next = tail === undefined ? others : [...others, { stream: { provider, providerInstanceId, turnId, itemId, streamKind, synthetic }, tail: tail.slice(-KEY_CLOSE_KEPT) }];
    if (next.length) this.withheld.set(event.threadId, next);
    else this.withheld.delete(event.threadId);
  }

  /** What to pass on in place of `event`, in order. Every event but streamed text is returned as it came. `last`: this
   * text is written out now, so none of it waits. */
  pass(event: RuntimeEvent, last = false): RuntimeEvent[] {
    const out: RuntimeEvent[] = [];
    let open = this.open.get(event.threadId);
    if (open && !(event.type === "content.delta" && sameStream(open.event, event))) {
      out.push(...this.settle(event.threadId));
      open = undefined;
    }
    if (event.type !== "content.delta") {
      if (event.type === "turn.completed") this.withheld.delete(event.threadId);
      return [...out, event];
    }
    const inside = this.withheld.get(event.threadId)?.find((one) => sameStream(one.stream, event))?.tail;
    let text = (inside ?? open?.tail ?? "") + event.delta;
    const context = open?.context ?? "";
    if (inside !== undefined) {
      const end = KEY_BLOCK_CLOSE.exec(text);
      this.mark(event, end ? undefined : text);
      if (!end) return out;
      // Text flows again from the block's last line, on a line of its own as it was written.
      text = `\n${text.slice(end.index)}`;
    }
    let cut = last ? text.length : unsettledStart(text);
    // Released as far as the body of a key block still open (too long to hold, or written out now): shown up to its first line only.
    const body = unfinishedKeyBody(text);
    const inKey = body >= 0 && cut >= body;
    if (inKey) {
      cut = body;
      this.mark(event, text.slice(body));
    }
    if (cut > 0) out.push(shown(event, inPlace(context, text.slice(0, cut))));
    if (last || inKey) this.open.delete(event.threadId);
    else this.open.set(event.threadId, { event, context: lineSoFar(context + text.slice(0, cut)), tail: text.slice(cut) });
    return out;
  }

  /** The text still waiting, for one conversation or for all: nothing more is coming to settle it. */
  close(threadId?: string): RuntimeEvent[] {
    const out = this.settle(threadId);
    if (threadId === undefined) this.withheld.clear();
    else this.withheld.delete(threadId);
    return out;
  }

  private settle(threadId?: string): RuntimeEvent[] {
    const out: RuntimeEvent[] = [];
    const one = threadId === undefined ? undefined : this.open.get(threadId);
    for (const [id, open] of threadId === undefined ? [...this.open] : one ? [[threadId, one] as const] : []) {
      this.open.delete(id);
      const body = unfinishedKeyBody(open.tail);
      if (body >= 0) this.mark(open.event, open.tail.slice(body));
      const tail = body < 0 ? open.tail : open.tail.slice(0, body);
      if (tail) out.push(shown(open.event, inPlace(open.context, tail), `${open.event.eventId}:end`));
    }
    return out;
  }
}
