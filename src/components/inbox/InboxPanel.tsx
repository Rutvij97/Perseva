import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Inbox, Maximize2, Minimize2, Search, X } from "lucide-react";
import type { InboxRow } from "../../../shared/inbox";
import { cn } from "@/lib/cn";
import { SEGMENTS, segment as segmentClass } from "@/lib/segments";
import { useAdvancedMode } from "@/lib/interface-mode";
import { tabKeys } from "@/lib/tab-keys";
import { t } from "@/lib/i18n";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { closeInbox, readInboxLine, readInboxRow, useInboxPanel, useInboxView, widenInbox } from "@/state/inbox";
import { InboxFixes, InboxThreads, useInboxElsewhere } from "./InboxActive";
import { InboxReading } from "./InboxReading";
import { InboxRowItem } from "./InboxRow";
import { matchesSearch, nextAfter } from "./inbox-answer";
import { firstSegment, INBOX_SEGMENTS, segmentOf, segmentRows, waitingCount, type InboxSegment } from "./inbox-view";
import type { LocaleKey } from "@/locales";
import { useInboxActions } from "./use-inbox-actions";
import { roundButtonCls } from "../bot-panel/rows";


const SEGMENT_NAME: Record<InboxSegment, LocaleKey> = { "needs-you": "inbox.segment.needsYou", finished: "inbox.segment.finished", "at-work": "inbox.segment.atWork" };
const SEGMENT_EMPTY: Record<InboxSegment, { title: LocaleKey; hint: LocaleKey }> = {
  "needs-you": { title: "inbox.empty", hint: "inbox.emptyHint" },
  finished: { title: "inbox.empty.finished", hint: "inbox.empty.finishedHint" },
  "at-work": { title: "inbox.empty.atWork", hint: "inbox.empty.atWorkHint" },
};

/** `overlay`: another side panel is open and the window cannot hold both beside the chat, so this one lies over it. */
export function InboxPanel({ overlay = false }: { overlay?: boolean }) {
  const view = useInboxView();
  const panel = useInboxPanel();
  const phone = useMediaQuery(PHONE_LAYOUT);
  const simple = !useAdvancedMode();
  const { run } = useInboxActions(view);
  const [now, setNow] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    if (panel.reading) readInboxLine(null);
    else closeInbox();
  };
  const reading = panel.reading ? view?.rows.find((row) => row.id === panel.reading) : undefined;
  const open = (row: InboxRow) => { readInboxRow(row); readInboxLine(row.id); };
  const elsewhere = useInboxElsewhere(view);
  // Three lists: what waits on the person, what bots finished or told them, and what bots are doing now.
  const counts: Record<InboxSegment, number> = {
    "needs-you": segmentRows(view, "needs-you").length + elsewhere.fixes.length + elsewhere.waiting.length,
    finished: segmentRows(view, "finished").length + elsewhere.unread.length,
    "at-work": elsewhere.working.length,
  };
  const [picked, setPicked] = useState<InboxSegment | null>(null);
  const segment = picked ?? firstSegment(counts);
  // A line opened from outside (a notice, the chat's card) shows in its own list behind it.
  const readingSegment = reading ? segmentOf(reading) : null;
  useEffect(() => { if (readingSegment) setPicked(readingSegment); }, [readingSegment]);
  const own = segmentRows(view, segment);
  const rows = own.filter((row) => matchesSearch(row, query));
  const threads = segment === "finished" ? elsewhere.unread : segment === "at-work" ? elsewhere.working : elsewhere.waiting;
  const nothing = own.length === 0 && threads.length === 0 && (segment !== "needs-you" || elsewhere.fixes.length === 0);
  const ids = rows.map((row) => row.id);
  const at = reading ? ids.indexOf(reading.id) : -1;

  const order = useRef<string[]>([]);
  if (at >= 0) order.current = ids;
  const waited = useRef<string | null>(null);
  useEffect(() => {
    if (!reading) { waited.current = null; return; }
    if (reading.tab !== "done") { waited.current = reading.id; return; }
    if (waited.current !== reading.id) return;
    waited.current = null;
    const next = nextAfter(order.current.filter((id) => id === reading.id || ids.includes(id)), reading.id);
    const row = next ? view?.rows.find((one) => one.id === next) : undefined;
    if (row) readInboxRow(row);
    // With nothing left in this list, the inbox goes back to the first list that holds anything.
    else setPicked(null);
    readInboxLine(row ? row.id : null);
  }, [reading, ids, view]);

  const step = (by: -1 | 1) => {
    const row = rows[at + by];
    if (row) open(row);
  };
  const count = waitingCount(view);
  const body = (
    <>
      {phone ? !reading && <h1 data-inbox-tab-chip className="flex h-16 shrink-0 items-center px-4 text-[22px] font-semibold tracking-tight text-ink">{t("inbox.panel.title")}</h1> : <div className="flex h-[50px] shrink-0 items-start gap-2.5 px-[13px] pt-[13px]">
        <div data-inbox-tab-chip className="flex h-[34px] min-w-0 flex-1 items-center gap-2 ps-1 text-[14px]">
          <Inbox size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
          <span className="min-w-0 truncate font-medium text-ink">{t("inbox.panel.title")}</span>
          {count > 0 && <span data-inbox-tab-count className="shrink-0 tabular-nums text-ink-tertiary">{count}</span>}
        </div>
        {!phone && (
          <button type="button" onClick={() => widenInbox(!panel.wide)} aria-pressed={Boolean(panel.wide)} aria-label={t(panel.wide ? "inbox.action.narrow" : "inbox.action.widen")}
            title={t(panel.wide ? "inbox.action.narrow" : "inbox.action.widen")} className={roundButtonCls}>
            {panel.wide ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
          </button>
        )}
        <button type="button" onClick={closeInbox} aria-label={t("inbox.action.closePanel")} title={t("inbox.action.closePanel")} className={roundButtonCls}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {reading && view ? (
          <InboxReading key={reading.id} view={view} row={reading} now={now} position={at >= 0 ? { index: at, count: rows.length } : null} onStep={step} />
        ) : (
          <>
            <div role="tablist" aria-label={t("inbox.panel.title")} data-inbox-segments onKeyDown={tabKeys} className={cn(SEGMENTS, "mx-[13px] mb-1 shrink-0", phone && "mx-4")}>
              {INBOX_SEGMENTS.map((id) => (
                <button key={id} type="button" role="tab" data-inbox-segment={id} aria-selected={segment === id} tabIndex={segment === id ? 0 : -1} onClick={() => { setPicked(id); setQuery(""); }}
                  className={segmentClass(segment === id, true)}>
                  {t(SEGMENT_NAME[id])}{counts[id] > 0 && <span data-inbox-segment-count className="tabular-nums"> · {counts[id]}</span>}
                </button>
              ))}
            </div>
            <div role="tabpanel" aria-label={t(SEGMENT_NAME[segment])} className="min-h-0 flex-1 overflow-y-auto">
              {own.length > 0 && <label className={cn("mx-[13px] my-2.5 flex h-8 items-center gap-2 rounded-lg bg-ink/[0.045] px-2.5 ring-[0.5px] ring-ink/[0.12] focus-within:ring-ink/30", phone && "mx-4")}>
                <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("inbox.search")} aria-label={t("inbox.search")}
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-tertiary [&::-webkit-search-cancel-button]:hidden" />
              </label>}
              {nothing ? (
                <div data-inbox-empty className="mx-auto flex max-w-[16rem] flex-col items-center px-4 py-10 text-center">
                  <Inbox size={22} strokeWidth={1.5} aria-hidden="true" className="text-ink-tertiary" />
                  <p className="mt-3 text-[14px] font-medium text-ink">{t(SEGMENT_EMPTY[segment].title)}</p>
                  <p className="mt-1 text-[13px] leading-[18px] text-ink-tertiary">{t(SEGMENT_EMPTY[segment].hint)}</p>
                </div>
              ) : (
                <>
                  {own.length > 0 && (
                    <div role="list" data-inbox-list aria-label={t(SEGMENT_NAME[segment])} className={cn("space-y-0.5 px-1.5 pb-1.5", phone && "px-2.5")}>
                      {rows.length === 0
                        ? <p className="px-4 py-8 text-center text-[13px] text-ink-secondary">{t("inbox.noMatch")}</p>
                        : rows.map((row) => <InboxRowItem key={row.id} row={row} now={now} onOpen={open} onAction={run} />)}
                    </div>
                  )}
                  {!query.trim() && segment === "needs-you" && <InboxFixes fixes={elsewhere.fixes} />}
                  {!query.trim() && (segment !== "needs-you" || threads.length > 0) && <div className={cn(own.length > 0 && "border-t border-hairline/40 pt-1.5", own.length === 0 && "pt-1.5")}><InboxThreads entries={threads} pin={segment === "at-work"} /></div>}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
  if (phone) {
    // One of the phone's tabs: a whole page that stops above the tab bar.
    return createPortal(
      <section aria-label={t("inbox.panel.title")} data-inbox-panel="page" onKeyDown={onKeyDown}
        className="fixed inset-0 bottom-[calc(58px+env(safe-area-inset-bottom,0px))] z-50 flex flex-col overflow-hidden bg-app pt-[env(safe-area-inset-top)]">
        {body}
      </section>,
      document.body,
    );
  }
  return (
    <aside aria-label={t("inbox.panel.title")} data-inbox-panel="side" data-wide={panel.wide ? "" : undefined} data-overlay={overlay ? "" : undefined} onKeyDown={onKeyDown}
      className={cn("animate-panel-in motion-reduce:animate-none flex h-full max-w-full shrink-0 flex-col",
        overlay ? "absolute inset-y-0 right-0 z-30 shadow-2xl" : "max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30",
        simple ? "border-l-[0.5px] border-ink/[0.06] bg-app" : "border-l border-hairline/40 bg-panel",
        panel.wide ? "w-[min(640px,60vw)]" : simple ? "w-[320px]" : "w-[380px]")}>
      {body}
    </aside>
  );
}
