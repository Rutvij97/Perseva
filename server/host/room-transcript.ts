import { DRAIN_COALESCE_MAX_ITEMS } from "../admission.ts";
import { digestPromptLine } from "../digest.ts";
import { escapeNotes, peerProvenanceNote, webhookPostNote } from "../peer-provenance.ts";
import { lineNote } from "../provenance-label.ts";
import { peerName } from "../peer-roster.ts";
import { roomReactionNote } from "../reactions.ts";
import { speakerOf, transcriptText, type PersonName } from "../replies.ts";
import { roomTurnNarrationIds } from "../room-reply.ts";
import type { Message, Store } from "../store.ts";

export const GROUP_CONTEXT_MESSAGES = DRAIN_COALESCE_MAX_ITEMS;
/** The most a window's lines come to, about twelve thousand tokens: every reply in a room is sent the window again. */
export const GROUP_CONTEXT_CHARS = 48_000;
/** No line is cut shorter than this to fit. */
const LINE_FLOOR = 1_200;

/** The length the longest lines are cut to so the window fits: short lines stay whole and the long ones share what is left. */
function lineCap(lengths: readonly number[]): number {
  const sorted = [...lengths].sort((a, b) => a - b);
  let left = GROUP_CONTEXT_CHARS;
  for (let at = 0; at < sorted.length; at++) {
    const share = Math.floor(left / (sorted.length - at));
    if (sorted[at]! > share) return Math.max(LINE_FLOOR, share);
    left -= sorted[at]!;
  }
  return Number.POSITIVE_INFINITY;
}

const shortened = (text: string, cap: number) => text.length <= cap ? text
  : `${text.slice(0, Math.floor(cap * 0.7))}\n[… ${text.length - cap} characters of this message are left out here …]\n${text.slice(text.length - Math.floor(cap * 0.3))}`;

export interface RoomLine {
  id: string;
  text: string;
}

export interface RoomWindow {
  text: string;
  lines: RoomLine[];
  order: string[];
  readable: string[];
}

export function isRoomContextMessage(m: Pick<Message, "kind" | "text" | "digest" | "roomRequest">): boolean {
  return Boolean((m.kind === "text" && m.text) || (m.kind === "digest" && m.digest) || m.roomRequest?.phase === "result");
}

export interface RoomTranscriptDeps {
  store: Pick<Store, "messagesFor">;
  teammateReportContext(requestId: string, readerBotId?: string): string;
}

export function createRoomTranscript({ store, teammateReportContext }: RoomTranscriptDeps) {
  function window(
    threadId: string,
    userName: PersonName,
    textOverrides?: ReadonlyArray<{ messageId: string; text: string }>,
    readerBotId?: string,
  ): RoomWindow {
    const messages = store.messagesFor(threadId);
    const messagesById = new Map(messages.map((message) => [message.id, message]));
    const overrides = new Map(textOverrides?.map((override) => [override.messageId, override.text]));
    const narration = roomTurnNarrationIds(messages);
    const context = messages.filter(isRoomContextMessage);
    const readable = context.filter((m) => !narration.has(m.id));
    // What the person last asked stays in view however much the bots said after it: a reply is to that.
    const asked = readable.findLast((m) => m.role === "user" && !m.peerAsk);
    const recent = readable.slice(-GROUP_CONTEXT_MESSAGES);
    const shown = asked && !recent.includes(asked) ? [asked, ...recent.slice(1)] : recent;
    const whole = shown
      .map((m) => {
        if (m.kind === "digest" && m.digest) {
          return digestPromptLine(m.digest, m.from ? peerName(m.from.name) : "a bot");
        }
        if (m.roomRequest?.phase === "result") {
          return teammateReportContext(m.roomRequest.id, readerBotId);
        }
        const overridden = overrides.get(m.id);
        const rendered = overridden !== undefined ? { ...m, text: overridden } : m;
        const person = speakerOf(userName, m);
        const speaker = m.role === "user" ? person : m.from ? peerName(m.from.name) : "Bot";
        const body = escapeNotes(transcriptText(rendered, messagesById, userName));
        // An outside app chose these words: the bot it is shown as reads the note too, and one JSON string cannot start a line of its own.
        if (m.webhookPost && m.role === "bot") return `${webhookPostNote(m.from?.name ?? "Bot")}\n${speaker}: ${JSON.stringify(body)}`;
        const note = lineNote(m, { shared: false, name: () => person });
        if (note) return `${note}\n${speaker}: ${JSON.stringify(body)}${roomReactionNote(m, userName)}`;
        const line = `${speaker}: ${body}${roomReactionNote(m, userName)}`;
        if (!m.peerPost || !m.from || m.from.botId === readerBotId) return line;
        return `${peerProvenanceNote({ botName: m.from.name, delivery: "post_to_room", unattended: m.peerPost.unattended })}\n${line}`;
      });
    const cap = lineCap(whole.map((text) => text.length));
    const texts = whole.map((text, index) => (shown[index] === asked ? text : shortened(text, cap)));
    return {
      text: texts.join("\n"),
      lines: shown.map((m, index) => ({ id: m.id, text: texts[index]! })),
      order: context.map((m) => m.id),
      readable: readable.map((m) => m.id),
    };
  }

  return { window };
}
