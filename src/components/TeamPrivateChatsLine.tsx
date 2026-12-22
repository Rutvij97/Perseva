import { t } from "@/lib/i18n";

const SEEN_KEY = (teamId: string) => `omb.team-private-chats.${teamId}`;

/** Whether this team's sentence is still to be said here; saying it marks it said, so it shows in one private chat only. */
export function teamPrivateChatsLineDue(teamId: string, storage: Pick<Storage, "getItem" | "setItem"> | null): boolean {
  if (!storage) return true;
  try {
    if (storage.getItem(SEEN_KEY(teamId))) return false;
    storage.setItem(SEEN_KEY(teamId), String(Date.now()));
    return true;
  } catch {
    return true;
  }
}

/** The team's welcome said it: the first private chat doesn't say it again. */
export function markTeamPrivateChatsLineSaid(teamId: string, storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage): void {
  try { if (storage && !storage.getItem(SEEN_KEY(teamId))) storage.setItem(SEEN_KEY(teamId), String(Date.now())); } catch {}
}
/** Who can read a team bot's shared chats (its main chat, a routine's report). */
export function sharedChatAudience(team: string, onlyPeopleAdded?: boolean): string {
  return onlyPeopleAdded ? t("team.sharedHeaderPeople") : t("team.sharedHeader", { team });
}
