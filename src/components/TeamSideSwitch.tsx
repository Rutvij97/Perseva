import { useRef, useState } from "react";
import { Lock, Users } from "lucide-react";

import { SEGMENTS, segment } from "@/lib/segments";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useShowThreads } from "@/lib/thread-preferences";
import { openBot, useStore, type AppState, type Bot, type Group } from "@/state/store";
import { setTeamSide, teamSideView, useTeamSide, type TeamSide } from "@/state/team-side";
import { markTeamPrivateChatsLineSaid } from "./TeamPrivateChatsLine";

const SIDES = [{ side: "me", label: "teamSide.me", Icon: Lock }, { side: "team", label: "teamSide.team", Icon: Users }] as const;
const HINT_KEY = (teamId: string) => `omb.team-side-hint.${teamId}`;
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** What the sidebar lists on the side its switch shows; off a team, everything as ever. */
export function useTeamSideLists(state: Pick<AppState, "bots" | "groups" | "config" | "revealThread">) {
  const { side } = useTeamSide();
  const last = useRef<{ inputs: readonly unknown[]; view: ReturnType<typeof teamSideView<Bot, Group>> } | null>(null);
  const inputs = [state.bots, state.groups, null, side] as const;
  if (!last.current || inputs.some((input, index) => input !== last.current!.inputs[index])) last.current = { inputs, view: teamSideView(state.bots, state.groups, null, side) };
  return last.current.view;
}

/** The side of the conversation a bot has on screen, on a team's Cloud; null anywhere else. */
export function useConversationSide(_bot: Bot): TeamSide | null {
  return null;
}

function hintDue(teamId: string): boolean {
  try {
    if (typeof localStorage === "undefined" || localStorage.getItem(HINT_KEY(teamId))) return false;
    localStorage.setItem(HINT_KEY(teamId), String(Date.now()));
    markTeamPrivateChatsLineSaid(teamId);
    return true;
  } catch {
    return false;
  }
}

/** The first time a person sees the switch on this device, one line says what its two sides are. It says who reads a
 * private chat too, so the first private chat's own sentence is not said on top of it. */
function FirstLine({ teamId }: { teamId: string }) {
  const [due] = useState(() => hintDue(teamId));
  if (!due) return null;
  return <p role="status" data-team-side-hint className="px-1 pt-1.5 text-[12px] leading-4 text-ink-secondary">{t("teamSide.hint")}</p>;
}

/**
 * At the top of a team's sidebar: "Just me", the person's private chats with each bot, and "Team", what everyone shares.
 * The sidebar lists the chosen side. `compact`: the sidebar as a rail of icons. `listOnly`: the sidebar covers the
 * conversation (a phone's bot list), so choosing a side changes the list and opens nothing.
 */
export function TeamSideSwitch({ compact, listOnly = false }: { compact: boolean; listOnly?: boolean }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const { team, side } = useTeamSide();
  const view = useTeamSideLists(state);
  if (!team || !view.switchable) return null;
  const choose = (next: TeamSide) => {
    if (next === side) return;
    setTeamSide(next, team);
    if (listOnly || state.activeView !== "chat") return;
    const there = teamSideView(state.bots, state.groups, team, next);
    if (there.groups.some((group) => group.id === state.selectedId)) return;
    const target = there.bots.find((bot) => bot.id === state.selectedId) ?? there.bots.find((bot) => !bot.sidebarHidden);
    const bot = target && state.bots.find((candidate) => candidate.id === target.id);
    if (bot) openBot(dispatch, bot, showThreads);
    else if (there.groups[0]) dispatch({ type: "select", id: there.groups[0].id });
  };
  return (
    <div data-team-side={side} className={compact ? "mx-auto mb-1" : "px-3 pb-1.5"}>
      <div role="radiogroup" aria-label={t("teamSide.label")}
        className={cn(SEGMENTS, compact && "flex-col rounded-xl")}>
        {SIDES.map(({ side: option, label, Icon }) => {
          const on = option === side;
          const unread = !on && view.unread[option];
          return (
            <button key={option} type="button" role="radio" aria-checked={on} data-team-side-option={option} onClick={() => choose(option)}
              aria-label={compact ? t(label) : undefined} title={compact ? t(label) : undefined}
              className={cn(segment(on), "relative flex items-center justify-center gap-1.5 whitespace-nowrap", FOCUS,
                compact ? "size-9 rounded-lg p-0" : "flex-1")}>
              {compact ? <Icon size={16} strokeWidth={1.75} aria-hidden="true" /> : t(label)}
              {unread && <span role="img" data-team-side-unread={option} aria-label={t("task.unread")}
                className={cn("size-1.5 rounded-full bg-accent", compact && "absolute right-1.5 top-1.5")} />}
            </button>
          );
        })}
      </div>
      {!compact && <FirstLine key={team.teamId} teamId={team.teamId} />}
    </div>
  );
}
