// A project's bots, one below the other: pressing a bot opens the conversation with it in that project. The first press
// starts that conversation; later ones go back to the newest. "Add or remove bots" is its own mode, so a press meant to
// open a chat never takes a bot out. Shown on the project's page (ProjectsPage).
import { useEffect, useRef, useState } from "react";
import { Check, MessageSquarePlus, Plus, UserMinus, Users } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { latestProjectThread, workProjectApi, type WorkProject } from "@/lib/work-projects";
import type { Bot } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { SIMPLE_ROW_FOCUS } from "./SidebarSimpleTop";

const ROW = "relative flex w-full items-center gap-2 rounded-[8px] text-left hover:bg-raised/50";
const QUIET_ROW = "flex w-full items-center gap-2 rounded-[8px] py-1.5 pl-2 pr-2 text-left text-[13px] text-ink-secondary hover:bg-raised/50 hover:text-ink touch:min-h-11";

/** `onMembers`: a bot was put in or taken out, with the project's bots as they are now. */
export function ProjectBots({ project, bots, activeThread, onOpen, fail, onMembers }: {
  project: WorkProject; bots: readonly Bot[]; activeThread: string | undefined; onOpen: (botId: string, threadId: string) => void; fail: (cause: unknown) => void;
  onMembers?: (botIds: string[]) => void;
}) {
  // Changing who is in the project is its own mode: the rows then show Remove and the other bots show Add, so a press
  // meant to open a chat never takes a bot out.
  const [managing, setManaging] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const asked = useRef(0);
  // Leaving the project (another one opened, the page put away) drops whatever answer is still on its way.
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const members = project.botIds.map((id) => bots.find((bot) => bot.id === id)).filter((bot): bot is Bot => Boolean(bot));
  const others = bots.filter((bot) => !bot.hidden && !project.botIds.includes(bot.id));
  /** Starts a conversation and opens it, unless the person has pressed something else here since: a slow answer must
   * not pull them back. One start at a time, so a second press does not make a second conversation. */
  const start = (botId: string) => {
    if (starting) return;
    const mine = (asked.current += 1);
    setStarting(botId);
    void workProjectApi.open(project.id, botId).then((opened) => { if (here.current && asked.current === mine) onOpen(opened.botId, opened.threadId); }, fail).finally(() => setStarting(null));
  };
  const press = (bot: Bot) => {
    // A second press on a row that is still starting is the same ask, not a new one that would drop its answer.
    if (starting === bot.id) return;
    asked.current += 1;
    const threadId = latestProjectThread(project, bot.id);
    // A conversation deleted since the list was read is gone from the bot too: start a new one, never show another.
    if (threadId && (bot.threadId === threadId || bot.tasks?.some((task) => task.threadId === threadId))) onOpen(bot.id, threadId);
    else start(bot.id);
  };
  return (
    <ul data-project-bots={project.id} className="flex flex-col gap-0.5">
      {members.map((bot) => {
        const here = project.threads.some((thread) => thread.botId === bot.id && thread.threadId === activeThread);
        const has = latestProjectThread(project, bot.id) !== undefined;
        return (
          <li key={bot.id} className="group/bot relative">
            <button type="button" data-project-bot={bot.id} aria-current={here ? "page" : undefined} aria-busy={starting === bot.id || undefined} disabled={managing}
              onClick={() => press(bot)}
              className={cn(ROW, SIMPLE_ROW_FOCUS, "py-1.5 pl-2 pr-9 touch:min-h-12 disabled:hover:bg-transparent", here && "bg-raised", starting === bot.id && "opacity-60")}>
              <BotAvatar bot={bot} size={28} animated={false} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] leading-5 text-ink">{bot.name}</span>
                {project.notes[bot.id] && <span className="block truncate text-[12px] leading-4 text-ink-secondary">{project.notes[bot.id]}</span>}
              </span>
            </button>
            {managing ? (
              <button type="button" data-project-remove-bot={bot.id} title={t("projects.removeNamed", { name: bot.name })} aria-label={t("projects.removeNamed", { name: bot.name })}
                onClick={() => { if (window.confirm(t("projects.confirmRemoveBot", { name: bot.name, project: project.name }))) void workProjectApi.removeBot(project.id, bot.id).then((answer) => onMembers?.(answer.project.botIds), fail); }}
                className="absolute right-1 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-danger hover:bg-raised touch:size-10">
                <UserMinus size={15} aria-hidden="true" />
              </button>
            ) : has && (
              <button type="button" onClick={() => start(bot.id)} title={t("projects.newWith", { name: bot.name })} aria-label={t("projects.newWith", { name: bot.name })}
                className="absolute right-1 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-tertiary opacity-0 hover:bg-raised hover:text-ink focus-visible:opacity-100 group-hover/bot:opacity-100 touch:size-10 touch:opacity-100">
                <MessageSquarePlus size={15} aria-hidden="true" />
              </button>
            )}
          </li>
        );
      })}
      {members.length === 0 && <li className="px-2 py-1 text-[12px] leading-relaxed text-ink-secondary">{t("projects.noBots")}</li>}
      {managing && others.map((bot) => (
        <li key={bot.id}>
          <button type="button" data-project-add-bot={bot.id} onClick={() => void workProjectApi.setBot(project.id, bot.id).then((answer) => onMembers?.(answer.project.botIds), fail)} className={cn(QUIET_ROW, "pr-1")}>
            <BotAvatar bot={bot} size={28} animated={false} /><span className="min-w-0 flex-1 truncate text-[14px]">{bot.name}</span>
            <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center touch:size-10"><Plus size={15} /></span>
            <span className="sr-only">{t("projects.addNamed", { name: bot.name })}</span>
          </button>
        </li>
      ))}
      <li>
        <button type="button" data-project-manage aria-pressed={managing} onClick={() => setManaging(!managing)} className={cn(QUIET_ROW, managing && "text-ink")}>
          {managing ? <Check size={15} aria-hidden="true" className="shrink-0" /> : <Users size={15} aria-hidden="true" className="shrink-0" />}{managing ? t("common.done") : t("projects.manageBots")}
        </button>
      </li>
    </ul>
  );
}
