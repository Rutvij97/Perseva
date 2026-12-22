// What a project's page lists under Chats: its Huddle (the one group chat with all of its bots) and the conversations
// each bot has in it. Also which group chats the sidebar still lists itself.
import type { Bot, Group } from "@/state/store";
import { t } from "./i18n";
import type { WorkProject } from "./work-projects";

export interface ProjectChat {
  threadId: string;
  bot: Bot;
  title: string;
  /** When it last had a message, else when it was opened. */
  at: number;
  unread: boolean;
  working: boolean;
}

/** The name a project's Huddle is made with: the group chat's own name everywhere it shows. */
export const huddleName = (project: string): string => t("projects.huddle.named", { name: project }).slice(0, 100);

/** The group chat that is the project's Huddle, when the project names one that still exists. */
export const huddleOf = (project: Pick<WorkProject, "huddleGroupId">, groups: readonly Group[]): Group | undefined =>
  project.huddleGroupId ? groups.find((group) => group.id === project.huddleGroupId && !group.dm) : undefined;

/** Whether any project's Huddle has something unread: group chats are off the sidebar's list, so the Projects place says so. */
export const huddleUnread = (projects: readonly Pick<WorkProject, "huddleGroupId">[], groups: readonly Group[]): boolean =>
  projects.some((project) => huddleOf(project, groups)?.unread === true);

/** The project's conversations that still exist, newest first, each with the bot it is with. */
export function projectChats(project: Pick<WorkProject, "threads">, bots: readonly Bot[]): ProjectChat[] {
  const chats: ProjectChat[] = [];
  for (const thread of project.threads) {
    const bot = bots.find((one) => one.id === thread.botId);
    const task = bot?.tasks?.find((one) => one.threadId === thread.threadId);
    if (!bot || !task || task.archivedAt) continue;
    const open = bot.threadId === thread.threadId;
    chats.push({
      threadId: thread.threadId, bot, title: task.title || bot.name, at: task.updatedAt ?? thread.startedAt ?? task.createdAt,
      unread: (open ? bot.unread : task.unread) === true, working: (open ? bot.busy : task.busy) === true,
    });
  }
  return chats.sort((left, right) => right.at - left.at);
}

/** The group chats the sidebar lists itself: every one that is not some project's Huddle (a Huddle is opened from its
 * project). Until the projects are known, and for someone who may not read them, that is all of them: a group chat is
 * never left with no place to be found. A direct-message channel is always listed. */
export function listedGroups<G extends Pick<Group, "id" | "dm">>(groups: readonly G[], shown: { loaded: boolean; refused: boolean; error: string | null; projects: readonly Pick<WorkProject, "huddleGroupId">[] }): G[] {
  if (!shown.loaded || shown.refused || shown.error) return [...groups];
  const taken = new Set(shown.projects.map((project) => project.huddleGroupId).filter(Boolean));
  return groups.filter((group) => group.dm || !taken.has(group.id));
}
