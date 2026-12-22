// The volatile half of a bot's instructions rides in a new session's first
// user message (prompt-split.ts withVolatileNote, launch form) so the system
// prompt file stays the same for every session of the bot. Fakes fold it back
// into "the system prompt" they record and drop it from "the prompt", so a
// test reads both as the model receives them.
const LAUNCH_NOTE = /^<system-reminder>\nThis part of your instructions changes from turn to turn, so it arrives here instead of in the system prompt\. It replaces any earlier copy:\n\n([\s\S]*?)\n<\/system-reminder>(?:\n\n)?/;

export function splitLaunchNote<T>(prompt: T): { note: string | null; prompt: T } {
  const message = (prompt as { message?: { content?: unknown } } | null)?.message;
  const content = message?.content;
  const strip = (text: string) => {
    const match = LAUNCH_NOTE.exec(text);
    return match ? { note: match[1]!, text: text.slice(match[0].length) } : null;
  };
  if (typeof content === "string") {
    const split = strip(content);
    if (split) return { note: split.note, prompt: { ...prompt, message: { ...message, content: split.text } } as T };
  } else if (Array.isArray(content)) {
    const at = content.findIndex((block: { type?: unknown; text?: unknown }) => block?.type === "text" && typeof block.text === "string");
    const split = at >= 0 ? strip(String(content[at].text)) : null;
    if (split) {
      const next = content.map((block, i) => (i === at ? { ...block, text: split.text } : block)).filter((_block, i) => i !== at || split.text);
      return { note: split.note, prompt: { ...prompt, message: { ...message, content: next } } as T };
    }
  }
  return { note: null, prompt };
}

const TWO_BLOCK_NOTE = /^(<system-reminder>\n[\s\S]*?)(?:\n\n(Current time when this message was sent: [\s\S]*))?\n<\/system-reminder>$/;

/** A user message whose note and message are two blocks, read as the one text a fake has always been given: the
 * note, then the line saying when the message was sent, then the message. */
export function asOneText<T>(prompt: T): T {
  const message = (prompt as { message?: { content?: unknown } } | null)?.message;
  const content = message?.content;
  if (!Array.isArray(content)) return prompt;
  const isText = (block: { type?: unknown; text?: unknown }) => block?.type === "text" && typeof block.text === "string";
  const at = content.findIndex((block) => isText(block) && TWO_BLOCK_NOTE.test(String(block.text)));
  if (at < 0) return prompt;
  const [, head, clock] = TWO_BLOCK_NOTE.exec(String(content[at].text))!;
  const after = isText(content[at + 1] ?? {}) ? String(content[at + 1].text) : null;
  const text = [`${head}\n</system-reminder>`, ...(clock ? [clock] : []), ...(after === null ? [] : [after])].join("\n\n");
  const next = [...content.slice(0, at), { ...content[at], text }, ...content.slice(at + (after === null ? 1 : 2))];
  return { ...prompt, message: { ...message, content: next.length === 1 ? text : next } } as T;
}
