// The Inbox row at the top of the sidebar, on every plan and with no account: the first of the fixed places
// (SidebarPlaces), with what waits on the person as its count and a dot while any bot is at work. It stays when nothing
// waits, with no count.
import { Inbox } from "lucide-react";
import { t } from "@/lib/i18n";
import { closeInbox, openInbox, useInboxPanel, useInboxSupport, useInboxView } from "@/state/inbox";
import { useTeamPeople } from "@/state/team-people";
import { inboxFixes, waitingCount } from "./inbox/inbox-view";
import { SidebarPlaceRow } from "./SidebarPlaces";

/** How many things in the inbox wait on the person; null where this server has no inbox. */
export function useInboxWaiting(): number | null {
  const support = useInboxSupport();
  const view = useInboxView();
  const team = useTeamPeople();
  return support === "no" ? null : waitingCount(view) + inboxFixes(team?.needsYou, view).length;
}

export function SidebarInboxRow({ icons, running, onOpened }: {
  icons: boolean;
  running: boolean;
  onOpened?: () => void;
}) {
  const count = useInboxWaiting();
  const { open } = useInboxPanel();
  if (count === null) return null;
  const shown = count > 9 ? "9+" : String(count);
  const label = count > 0 ? t("inbox.row.count", { count }) : t("inbox.panel.title");
  const toggle = () => {
    if (open) closeInbox();
    else { openInbox(); onOpened?.(); }
  };
  return (
    <SidebarPlaceRow place="inbox" label={t("inbox.panel.title")} title={label} icons={icons} active={open}
      icon={(size, strokeWidth) => <Inbox size={size} strokeWidth={strokeWidth} aria-hidden="true" />}
      alert={count > 0 ? shown : undefined} dot={running && "success"} onClick={toggle}
      data={{ "data-sidebar-inbox": count, ...(running ? { "data-inbox-running": "" } : {}) }} />
  );
}
