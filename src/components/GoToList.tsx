// The "Go to" results of a search: the app's places, its settings pages and a bot's pages (lib/go-to). Drawn at the top
// of the sidebar's own search results; the command palette draws the same list in its own rows.
import { goToMatches, type GoTo } from "@/lib/go-to";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useWorkProjects } from "@/lib/work-projects";
import { useInboxSupport } from "@/state/inbox";
import { useStore } from "@/state/store";

import { BotAvatar } from "./Avatar";

/** What a search for these words can go to. `admin`: false once this person is known not to run the home. */
export function useGoTo(query: string, admin: boolean | null = null): GoTo[] {
  const { state, dispatch } = useStore();
  const advanced = useAdvancedMode();
  const projects = useWorkProjects();
  const inbox = useInboxSupport();
  // No cache: an empty search answers at once, and a typed one is a few dozen string checks.
  return goToMatches(query, {
    bots: state.bots, selectedId: state.selectedId, advanced, dispatch,
    inbox: inbox !== "no", projects: projects.loaded && !projects.refused,
    remote: window.ogb?.remoteClient?.active === true, admin: admin !== false,
    desktop: { workspaces: Boolean(window.ogb?.environments), organization: Boolean(window.ogb?.organization) },
  });
}

/** The picture at the start of a row: the bot whose page it is, or the page's own icon. */
export function GoToIcon({ item, size = 18 }: { item: GoTo; size?: number }) {
  const Icon = item.icon;
  // One box for both, so the names beside them start on one line.
  return (
    <span className="flex shrink-0 items-center justify-center" style={{ width: size + 2, height: size + 2 }}>
      {item.bot
        ? <BotAvatar bot={item.bot} state="happy" size={size + 2} animated={false} />
        : <Icon size={size} strokeWidth={1.75} aria-hidden="true" className="text-ink-secondary" />}
    </span>
  );
}

/** `onGo`: a row was chosen (the search is cleared then). */
export function SidebarGoTo({ items, onGo }: { items: GoTo[]; onGo: () => void }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label={t("goTo.heading")} data-sidebar-go-to className="px-3 pb-2">
      <div className="px-2 pb-1.5 pt-2 text-[12px] leading-4 text-ink-secondary">{t("goTo.heading")}</div>
      {items.map((item) => (
        <button key={item.id} type="button" data-go-to={item.id} onClick={() => { item.go(); onGo(); }}
          className="flex min-h-9 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left text-ink outline-none transition-colors hover:bg-raised/50 focus-visible:ring-2 focus-visible:ring-accent/60">
          <GoToIcon item={item} />
          <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5">{item.label}</span>
          <span className="shrink-0 text-[12px] leading-4 text-ink-tertiary">{item.hint}</span>
        </button>
      ))}
    </nav>
  );
}
