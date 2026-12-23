import type { ReactNode } from "react";

import { shownPersonName } from "../../shared/bot-owner";
import type { ResolvedSender } from "../../shared/wire";
import { t } from "@/lib/i18n";
import { type Bot } from "@/state/store";

type Waiting = { queueId: string; text: string; sender?: ResolvedSender };
/** "Next: Tom's request, then 2 more", or null when nothing waits. */
export function nextLine(waiting: readonly Waiting[], viewer: string): string | null {
  const [head] = waiting;
  if (!head) return null;
  const mine = head.sender?.id === viewer;
  const name = shownPersonName(head.sender?.name ?? "");
  const more = waiting.length - 1;
  if (more > 0) return mine ? t("chat.queue.nextYoursMore", { count: more }) : t("chat.queue.nextMore", { name, count: more });
  return mine ? t("chat.queue.nextYours") : t("chat.queue.next", { name });
}

/** In a Team Cloud conversation several people write in: the working line's lead, the quiet line under it, and whether
 * the viewer may act on a request someone made. */
export function useSharedRun(_bot: Bot, _advanced: boolean): { label?: string; line: ReactNode; mayAct: (asker: ResolvedSender | undefined) => boolean } {
  return { line: null, mayAct: () => true };
}
