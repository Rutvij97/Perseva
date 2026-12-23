// The bar at the foot of the phone: five places that never move. It is drawn only on the places themselves; inside a
// chat the composer has the foot of the screen.
import { CalendarDays, FolderKanban, Inbox, MessageSquare, UserRound, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { PHONE_TABS, type PhoneTab } from "@/lib/phone-tabs";

const TABS: Record<PhoneTab, { icon: LucideIcon; label: LocaleKey }> = {
  chats: { icon: MessageSquare, label: "phone.tab.chats" },
  inbox: { icon: Inbox, label: "inbox.panel.title" },
  calendar: { icon: CalendarDays, label: "sidebar.place.calendar" },
  projects: { icon: FolderKanban, label: "sidebar.nav.projects" },
  you: { icon: UserRound, label: "phone.tab.you" },
};

/** `waiting`: how many things in the inbox wait on the person. `calendarAlert`: a routine failed and nobody has looked.
 * `projectsUnread`: a project's Huddle has something new.
 * `hidden`: the tabs to leave out (Projects, for a session the server gives no projects). */
export function PhoneTabBar({ current, waiting = 0, calendarAlert = false, projectsUnread = false, hidden = [], onSelect }: {
  current: PhoneTab;
  waiting?: number;
  calendarAlert?: boolean;
  projectsUnread?: boolean;
  hidden?: readonly PhoneTab[];
  onSelect: (tab: PhoneTab) => void;
}) {
  return (
    <nav aria-label={t("phone.tabs")} data-phone-tabs className="relative z-40 flex h-(--phone-tab-bar) shrink-0 animate-fade-in items-stretch border-t border-hairline bg-app px-1 md:hidden">
      {PHONE_TABS.filter((tab) => !hidden.includes(tab)).map((tab) => {
        const { icon: Icon, label } = TABS[tab];
        const active = tab === current;
        const name = tab === "inbox" && waiting > 0 ? t("inbox.row.count", { count: waiting }) : tab === "calendar" && calendarAlert ? t("sidebar.place.calendarNeedsYou") : t(label);
        return (
          <button key={tab} type="button" data-phone-tab={tab} aria-label={name} aria-current={active ? "page" : undefined} onClick={() => onSelect(tab)}
            className={cn("flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60", active ? "text-accent" : "text-ink-secondary")}>
            <span className="relative flex">
              <Icon size={22} strokeWidth={active ? 2 : 1.75} aria-hidden="true" />
              {tab === "inbox" && waiting > 0 && <span aria-hidden="true" data-phone-tab-count className="absolute -right-2.5 -top-1.5 flex min-w-4 items-center justify-center rounded-full bg-warning px-1 text-[11px] font-semibold leading-4 text-panel ring-2 ring-app">{waiting > 9 ? "9+" : waiting}</span>}
              {tab === "calendar" && calendarAlert && <span aria-hidden="true" data-phone-tab-dot className="absolute -right-1 -top-0.5 size-2.5 rounded-full bg-danger ring-2 ring-app" />}
              {tab === "projects" && projectsUnread && <span aria-hidden="true" data-phone-tab-dot="unread" className="absolute -right-1 -top-0.5 size-2.5 rounded-full bg-accent ring-2 ring-app" />}
            </span>
            <span aria-hidden="true" className="max-w-full truncate px-0.5 text-[11px] font-medium leading-3">{t(label)}</span>
          </button>
        );
      })}
    </nav>
  );
}
