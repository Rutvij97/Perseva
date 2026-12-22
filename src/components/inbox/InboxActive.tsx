// What the inbox lists beyond its own lines, each opening where it is: what a team's person has to fix (Needs you), the
// conversations with something unread (Finished), and the ones a bot is working in now (At work), with the pin that
// keeps those open in the sidebar.
import { Pin, PinOff } from "lucide-react";
import type { InboxView } from "../../../shared/inbox";
import type { NeedsYouItem } from "../../../shared/today";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { useTeamPeople } from "@/state/team-people";
import { AttentionThreadRows, attentionJumpAction, crossBotAttentionThreads, type AttentionThread } from "../SidebarBotActivity";
import { NeedsYouLine } from "../TeamOwner";
import { setAttentionPinned, useAttentionPinned } from "./attention-pinned";
import { closeInbox, leftInboxForChat } from "@/state/inbox";
import { inboxFixes } from "./inbox-view";

export interface InboxElsewhere {
  /** What a team's person has to fix. */
  fixes: NeedsYouItem[];
  /** Conversations a bot is working in now, or has work queued for. */
  working: AttentionThread[];
  /** Conversations waiting on the person that no line of the inbox already stands for. */
  waiting: AttentionThread[];
  /** Conversations with something unread that no line of the inbox already stands for. */
  unread: AttentionThread[];
}

/** The conversations and fixes the inbox lists beside its own lines. */
export function useInboxElsewhere(view: InboxView | null): InboxElsewhere {
  const { state } = useStore();
  const team = useTeamPeople();
  const rows = view?.rows ?? [];
  const asked = new Set(rows.filter((row) => row.tab === "needs-you").map((row) => row.origin?.threadId));
  const news = new Set(rows.filter((row) => row.tab === "info").map((row) => row.origin?.threadId));
  const entries = crossBotAttentionThreads(state.bots, state.pendingQueued, undefined, state.groups).filter((entry) => !asked.has(entry.task.threadId));
  return { fixes: inboxFixes(team?.needsYou, view), ...sortedAttention(entries, news) };
}

type Sortable = { task: { threadId: string; busy?: boolean; activity?: string; queued?: boolean; waitingForTeammates?: boolean; unread?: boolean } };
/** Which of the inbox's three lists each conversation belongs in. Waiting on the person is Needs you; waiting on a
 * teammate is work still going on; Finished is only what has something unread that no inbox line already stands for. */
export function sortedAttention<T extends Sortable>(entries: readonly T[], news: ReadonlySet<string | undefined>): { waiting: T[]; working: T[]; unread: T[] } {
  const atWork = (task: Sortable["task"]) => task.busy === true || task.activity === "working" || task.queued === true || task.waitingForTeammates === true;
  const onYou = (task: Sortable["task"]) => task.activity === "waiting-on-you";
  return {
    waiting: entries.filter((entry) => onYou(entry.task)),
    working: entries.filter((entry) => !onYou(entry.task) && atWork(entry.task)),
    unread: entries.filter((entry) => !onYou(entry.task) && !atWork(entry.task) && entry.task.unread === true && !news.has(entry.task.threadId)),
  };
}

export function InboxFixes({ fixes }: { fixes: NeedsYouItem[] }) {
  if (fixes.length === 0) return null;
  return (
    <section data-inbox-fixes className="px-1.5 pb-1.5">
      {fixes.map((item) => <NeedsYouLine key={`${item.kind}:${item.id}`} item={item} onOpened={closeInbox} />)}
    </section>
  );
}

/** Conversations, each opening where it is. `pin`: the At work list's switch that keeps them open in the sidebar. */
export function InboxThreads({ entries, pin = false }: { entries: AttentionThread[]; pin?: boolean }) {
  const { dispatch } = useStoreRef();
  const pinned = useAttentionPinned();
  if (entries.length === 0 && !pin) return null;
  return (
    <section data-inbox-active aria-label={t("attention.title")} className="px-1.5 pb-1.5">
      {pin && (
        <div className="flex items-center gap-1 px-2 py-0.5">
          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink-secondary">{t("attention.title")}</span>
          <button type="button" data-inbox-pin onClick={() => setAttentionPinned(!pinned)} aria-pressed={pinned} aria-label={t(pinned ? "attention.unpin" : "attention.pin")} title={t(pinned ? "attention.unpin" : "attention.pin")}
            className="flex size-6 items-center justify-center rounded-md text-ink-secondary hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            {pinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
          </button>
        </div>
      )}
      <AttentionThreadRows inset entries={entries} onJump={(entry) => { dispatch(attentionJumpAction(entry)); leftInboxForChat(); }} />
    </section>
  );
}
