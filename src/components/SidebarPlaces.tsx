// The places at the top of the sidebar that never move: Inbox (its own file, SidebarInboxRow), then Calendar, Projects
// and Team. They used to be entries in the menu behind the person's initial, where few found them. All four are drawn
// by the one row below, in the look of the app's tools list, so they read as one group.
import { CalendarDays, FolderKanban, UsersRound } from "lucide-react";
import { useEffect, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { huddleUnread } from "@/lib/project-chats";
import { focusWorkProject, useWorkProjects, watchWorkProjects } from "@/lib/work-projects";
import { useStore } from "@/state/store";
import { useAutomationsNeedYou } from "./SidebarFooterNav";

/** One fixed row. `icons`: the sidebar shows pictures only. `count`: a quiet
 * number at the row's end (how many there are); `alert`: a filled one (how many wait on the person). `dot`: a small
 * mark on the icon: green for work under way, red for something that failed, the app's unread colour for something new. */
export function SidebarPlaceRow({ place, label, title = label, icon, active, icons, count, alert, dot, dotId, tourId, onClick, data }: {
  place: string;
  label: string;
  title?: string;
  icon: (size: number, strokeWidth: number) => ReactNode;
  active: boolean;
  icons: boolean;
  count?: string;
  alert?: string;
  dot?: "success" | "danger" | "unread" | false;
  /** A name tests find the dot by. */
  dotId?: string;
  /** The guided tour's name for this row. */
  tourId?: string;
  onClick: () => void;
  data?: Record<string, string | number>;
}) {
  const mark = dot && <span data-place-dot={dot} data-testid={dotId} aria-hidden="true" className={cn("absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-panel", dot === "danger" ? "bg-danger" : dot === "unread" ? "bg-accent" : "bg-success", icons ? "size-3" : "size-2.5")} />;
  if (icons) {
    return (
      <button type="button" data-tour={tourId} data-sidebar-place={place} {...data} aria-label={title} title={title} aria-pressed={active} onClick={onClick}
        className={cn("relative mx-auto mb-1 flex size-[46px] shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus", active && "bg-raised text-ink")}>
        {icon(20, 1.5)}
        {alert && <span aria-hidden="true" data-place-alert {...(place === "inbox" ? { "data-inbox-count": "" } : {})} className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-warning px-0.5 text-[10px] font-semibold leading-4 text-panel">{alert}</span>}
        {mark}
      </button>
    );
  }
  // The app's own compact navigation row (the one its tools list uses): a plain icon, the name, and what counts at its end.
  return (
    <div className="px-3 pb-0.5">
      <button type="button" data-tour={tourId} data-sidebar-place={place} {...data} aria-label={title} title={title} aria-pressed={active} aria-current={active ? "page" : undefined} onClick={onClick}
        className={cn("relative flex min-h-9 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left text-ink outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/60", active ? "bg-raised" : "hover:bg-raised/50")}>
        <span className={cn("relative flex shrink-0", active ? "text-ink" : "text-ink-secondary")}>
          {icon(18, 1.75)}
          {mark}
        </span>
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5">{label}</span>
        {/* Counts end where the section headings' counts end: those leave room for their menu button. */}
        {alert && <span aria-hidden="true" data-place-alert {...(place === "inbox" ? { "data-inbox-count": "" } : {})} className="mr-[22px] shrink-0 rounded-full bg-warning px-1.5 text-[11px] font-semibold tabular-nums text-panel">{alert}</span>}
        {!alert && count && <span aria-hidden="true" data-place-count className="mr-7 min-w-4 shrink-0 text-center text-[12px] tabular-nums leading-4 text-ink-secondary">{count}</span>}
      </button>
    </div>
  );
}

/** Calendar, Projects and Team, under the Inbox row. `onOpened`: a place was opened (the phone's list closes then). */
export function SidebarPlaces({ icons, onOpened }: { icons: boolean; onOpened?: () => void }) {
  const { state, dispatch } = useStore();
  const automationsNeedYou = useAutomationsNeedYou();
  const projects = useWorkProjects();
  // Advanced mode's section headings sit tight under whatever is above them; Simple mode's list brings its own room.
  const advanced = useAdvancedMode();
  useEffect(() => watchWorkProjects(), []);
  const bots = state.bots.filter((bot) => !bot.hidden).length;
  const open = (act: () => void) => () => { act(); onOpened?.(); };
  return (
    <nav aria-label={t("sidebar.places")} data-tour="places" data-sidebar-places className={icons ? "contents" : advanced ? "block pb-2.5" : undefined}>
      <SidebarPlaceRow place="calendar" label={t("sidebar.place.calendar")} title={automationsNeedYou ? t("sidebar.place.calendarNeedsYou") : t("sidebar.place.calendar")}
        icon={(size, strokeWidth) => <CalendarDays size={size} strokeWidth={strokeWidth} aria-hidden="true" />}
        active={state.activeView === "routines"} icons={icons} dot={automationsNeedYou && "danger"} dotId="routines-attention" tourId="nav-automations"
        onClick={open(() => dispatch({ type: "showRoutines", view: "calendar" }))} />
      {/* Only an admin's session can read projects: for anyone else the server refuses and there is no row. */}
      {projects.loaded && !projects.refused && (
        <SidebarPlaceRow place="projects" label={t("sidebar.nav.projects")}
          icon={(size, strokeWidth) => <FolderKanban size={size} strokeWidth={strokeWidth} aria-hidden="true" />}
          active={state.activeView === "projects"} icons={icons} dot={huddleUnread(projects.projects, state.groups) && "unread"} count={projects.projects.length ? String(projects.projects.length) : undefined}
          onClick={open(() => { focusWorkProject(null); dispatch({ type: "showProjects" }); })} />
      )}
      <SidebarPlaceRow place="team" label={t("sidebar.place.team")}
        icon={(size, strokeWidth) => <UsersRound size={size} strokeWidth={strokeWidth} aria-hidden="true" />}
        active={state.activeView === "team-map"} icons={icons} count={bots ? String(bots) : undefined} tourId="team-tools"
        onClick={open(() => dispatch({ type: "showTeamMap" }))} />
    </nav>
  );
}
