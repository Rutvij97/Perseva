// Search that finds features: type "calendar", "soul" or "dark mode" and go there. One list of the app's places, the
// pages of its settings and the pages of a bot, matched by name and by the words people use for them. The sidebar's
// search and the command palette both draw it.
import { CalendarDays, FolderKanban, Inbox, Keyboard, Puzzle, Settings, UsersRound, type LucideIcon } from "lucide-react";

import { BOT_SECTIONS } from "@/components/bot-settings/sections";
import { sectionTarget } from "@/components/bot-panel/page-registry";
import { openBotSettings } from "@/components/bot-panel/panel-link";
import { SECTIONS, SIMPLE_HIDDEN_SECTIONS } from "@/components/settings-sections";
import { t } from "@/lib/i18n";
import { focusWorkProject } from "@/lib/work-projects";
import { openInbox } from "@/state/inbox";
import type { Action, AppSettingsSection, Bot } from "@/state/store";

export interface GoTo {
  id: string;
  label: string;
  /** What kind of page it is, at the row's end. */
  hint: string;
  icon: LucideIcon;
  /** The bot whose page this is, drawn in place of the icon. */
  bot?: Bot;
  go: () => void;
}

export interface GoToContext {
  bots: readonly Bot[];
  /** The bot or group that is open: its pages come first. */
  selectedId: string | null;
  advanced: boolean;
  /** Whether this session has an inbox, and may read projects. */
  inbox: boolean;
  projects: boolean;
  /** False for someone who is known not to run this home: pages that show only its owner anything are not offered. */
  admin?: boolean;
  /** A window onto another computer's app shows only a few settings pages. */
  remote: boolean;
  /** Desktop extras the page can reach (its own workspaces, its organization). */
  desktop: { workspaces: boolean; organization: boolean };
  dispatch: (action: Action) => void;
}

/** The most of each kind a search shows, so a common word never buries the bots under it. */
const PLACE_LIMIT = 5, BOT_PAGE_LIMIT = 3;

// Settings pages whose audience is decided inside Settings (an owner's pages, an edition's): its own search finds those.
const SETTINGS_ASKS_FIRST: readonly AppSettingsSection[] = ["botAccess", "workspaces", "people", "activity", "clients", "harness", "skills"];
// Words people use that the page's own list of words leaves out.
const MORE_WORDS: Partial<Record<AppSettingsSection, string[]>> = { appearance: ["dark mode", "light mode", "dark", "colors", "colours", "look"] };

/** 0 for no match; higher is better: the name starts with the words, the name holds them, a word for it holds them. */
function score(query: string, name: string, words: readonly string[]): number {
  const label = name.toLowerCase();
  if (label.startsWith(query)) return 3;
  if (label.includes(query)) return 2;
  return words.some((word) => word.toLowerCase().includes(query)) ? 1 : 0;
}

interface Scored extends GoTo { score: number }
const best = (items: Scored[], limit: number): Scored[] => items.filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);

function places(query: string, context: GoToContext): Scored[] {
  const { dispatch } = context;
  const place = (id: string, name: string, icon: LucideIcon, words: string[], go: () => void): Scored => ({ id: `place:${id}`, label: name, hint: t("goTo.place"), icon, go, score: score(query, name, words) });
  return [
    ...(context.inbox ? [place("inbox", t("inbox.panel.title"), Inbox, ["needs you", "approvals", "questions", "finished", "waiting"], () => openInbox())] : []),
    place("calendar", t("sidebar.place.calendar"), CalendarDays, ["routines", "schedule", "automations", "triggers", "webhook", "cron", "recurring"], () => dispatch({ type: "showRoutines", view: "calendar" })),
    ...(context.projects ? [place("projects", t("sidebar.nav.projects"), FolderKanban, ["project", "huddle", "instructions", "files"], () => { focusWorkProject(null); dispatch({ type: "showProjects" }); })] : []),
    place("team", t("sidebar.place.team"), UsersRound, ["departments", "map", "org chart", "manager", "all bots"], () => dispatch({ type: "showTeamMap" })),
    place("apps", t("sidebar.nav.apps"), Puzzle, ["connect", "integrations", "gmail", "slack", "notion", "github", "google"], () => dispatch({ type: "togglePlugins", open: true })),
    place("settings", t("sidebar.menu.settings"), Settings, ["preferences", "options"], () => dispatch({ type: "toggleAppSettings", open: true })),
    place("shortcuts", t("sidebar.menu.shortcuts"), Keyboard, ["keys", "hotkeys"], () => dispatch({ type: "toggleShortcuts", open: true })),
  ];
}

function settingsPages(query: string, context: GoToContext): Scored[] {
  return SECTIONS
    .filter((entry) => !SETTINGS_ASKS_FIRST.includes(entry.id))
    .filter((entry) => !context.remote || entry.id === "companion" || entry.id === "appearance")
    .filter((entry) => entry.id !== "desktopWorkspaces" || context.desktop.workspaces)
    .filter((entry) => entry.id !== "organization" || context.desktop.organization)
    .filter((entry) => context.advanced || !SIMPLE_HIDDEN_SECTIONS.includes(entry.id))
    .filter((entry) => context.admin !== false || entry.id !== "usage")
    .map((entry): Scored => {
      const name = t(entry.labelKey);
      return {
        id: `settings:${entry.id}`, label: t("goTo.settingsPath", { page: name }), hint: t("sidebar.menu.settings"), icon: entry.icon,
        go: () => context.dispatch({ type: "toggleAppSettings", open: true, section: entry.id }),
        score: score(query, name, [...entry.keywords, ...(MORE_WORDS[entry.id] ?? [])]),
      };
    });
}

/** A bot's pages. "scout memory" names the bot; "memory" alone offers the open bot's page first, then a couple more. */
function botPages(query: string, context: GoToContext): Scored[] {
  const visible = context.bots.filter((bot) => !bot.hidden);
  const words = query.split(/\s+/);
  const named = words.length > 1 ? visible.filter((bot) => words.some((word) => bot.name.toLowerCase().startsWith(word))) : [];
  const rest = named.length ? words.filter((word) => !named.some((bot) => bot.name.toLowerCase().startsWith(word))).join(" ") : query;
  if (!rest) return [];
  // Only a page that opens as itself: who can see a bot and its Slack are offered by the bot's own page when they
  // apply, and the simple bot page has no place of its own for a few (they would all open its first tab).
  const lands = (id: (typeof BOT_SECTIONS)[number]["id"]) => { if (id === "visibility" || id === "slack") return false; const target = sectionTarget(id); return context.advanced || target.tab !== "details" || Boolean(target.page ?? target.anchor); };
  const pages = BOT_SECTIONS.filter((entry) => entry.labelKey && entry.id !== "overview" && lands(entry.id))
    .map((entry) => ({ entry, name: t(entry.labelKey!), score: score(rest, t(entry.labelKey!), entry.keywords) }))
    .filter((page) => page.score > 0).sort((a, b) => b.score - a.score);
  const page = pages[0];
  if (!page) return [];
  const open = visible.find((bot) => bot.id === context.selectedId);
  const bots = named.length ? named : [...(open ? [open] : []), ...visible.filter((bot) => bot !== open)];
  return bots.slice(0, BOT_PAGE_LIMIT).map((bot) => ({
    id: `bot:${bot.id}:${page.entry.id}`, label: t("goTo.botPath", { bot: bot.name, page: page.name }), hint: t("goTo.botPage"), icon: page.entry.icon, bot,
    go: () => openBotSettings(context.dispatch, page.entry.id, { botId: bot.id }), score: page.score,
  }));
}

/** What a search for these words can go to, best first (a page named by the words before one that only mentions them);
 * empty for fewer than two letters. */
export function goToMatches(search: string, context: GoToContext): GoTo[] {
  const query = search.trim().toLowerCase();
  if (query.length < 2) return [];
  const found = [...best([...places(query, context), ...settingsPages(query, context)], PLACE_LIMIT), ...botPages(query, context)];
  return found.sort((a, b) => b.score - a.score).map(({ score: _score, ...item }) => item);
}
