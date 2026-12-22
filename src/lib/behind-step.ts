import type { Message } from "@/state/store";

const isAsk = (message: Message) => message.role === "user" && message.kind === "text";
const isRunningCall = (message: Message) => message.kind === "activity" && Boolean(message.tool?.itemId) && message.tool?.ok === undefined;

/** The person's newest message that a working bot holds unread behind a tool call still running, if there is one. */
export function messageBehindStep(messages: readonly Message[], busy: boolean): string | null {
  if (!busy) return null;
  const waiting = messages.findLastIndex((message) => isAsk(message) && message.steered === true);
  if (waiting < 0) return null;
  for (let i = waiting + 1; i < messages.length; i++) if (messages[i]!.role === "bot") return null;
  let asked = waiting - 1;
  while (asked >= 0 && !(isAsk(messages[asked]!) && !messages[asked]!.steered)) asked--;
  for (let i = asked + 1; i < waiting; i++) if (isRunningCall(messages[i]!)) return messages[waiting]!.id;
  return null;
}
