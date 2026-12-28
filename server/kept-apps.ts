// Connected apps kept for chosen bots and departments. An app with no record here is the whole workspace's, as every
// app was before this file; one with a record is, to any other bot, not there. A bot's own switches and grants still
// apply on top: this only ever takes away.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { serviceSlugFor, serviceSlugForCandidates } from "./connector-verdict.ts";
import { keepDamagedState } from "./damaged-state.ts";

export const KEPT_APPS_FILE = "kept-apps.json";

const usersSchema = z.object({ bots: z.array(z.string().min(1).max(128)).max(500), teams: z.array(z.string().min(1).max(200)).max(200) });
const fileSchema = z.object({ version: z.literal(1), apps: z.record(z.string().min(1).max(120), usersSchema) });

export type AppUsers = z.infer<typeof usersSchema>;
export interface AppUser { id: string; name?: string; section?: string }

const mayUse = (users: AppUsers, bot: AppUser): boolean => {
  const team = bot.section?.trim();
  return users.bots.includes(bot.id) || Boolean(team && users.teams.includes(team));
};

export function createKeptApps(dataDir: string) {
  const file = join(dataDir, KEPT_APPS_FILE);
  let apps: Record<string, AppUsers> | null = null;
  // A record that cannot be read keeps every app it may have named from every bot: opening them all would be the worse mistake.
  let unread = false;

  const read = (): Record<string, AppUsers> => {
    if (apps) return apps;
    apps = {};
    if (!existsSync(file)) return apps;
    try { apps = fileSchema.parse(JSON.parse(readFileSync(file, "utf8"))).apps; } catch { unread = keepDamagedState(file); }
    return apps;
  };
  const write = (next: Record<string, AppUsers>): void => {
    writeFileAtomic(file, JSON.stringify({ version: 1, apps: next }, null, 2), { mode: 0o600 });
    apps = next;
    unread = false;
  };

  return {
    all: (): Readonly<Record<string, AppUsers>> => read(),
    /** True while the record on disk could not be read: no bot runs a connected-app call until it is set again. */
    unreadable: (): boolean => { read(); return unread; },
    /** The apps this bot may not use because they are kept for others. */
    keptFrom(bot: AppUser): string[] {
      return Object.entries(read()).flatMap(([slug, users]) => (mayUse(users, bot) ? [] : [slug]));
    },
    /** Keeps an app for the named bots and departments, or gives it back to every bot with null. */
    set(slug: string, users: AppUsers | null): void {
      const { [slug]: _was, ...rest } = read();
      write(users ? { ...rest, [slug]: { bots: [...new Set(users.bots)], teams: [...new Set(users.teams.map((team) => team.trim()).filter(Boolean))] } } : rest);
    },
    /** Follows a department's new name, or forgets a department or a bot that is gone. An app kept for those alone stays kept. */
    follow(change: { team: string; to?: string } | { bot: string }): void {
      const before = read();
      const next = Object.fromEntries(Object.entries(before).map(([slug, users]) => [slug, "bot" in change
        ? { ...users, bots: users.bots.filter((id) => id !== change.bot) }
        : { ...users, teams: [...new Set(users.teams.flatMap((team) => (team !== change.team ? [team] : change.to ? [change.to] : [])))] }]));
      if (JSON.stringify(next) !== JSON.stringify(before)) write(next);
    },
    /** Why this bot's call is not run, when it reaches an app kept for others. `calls` as shared/outbound.ts names them; a
     * call that runs code (`COMPOSIO_PROXY_EXECUTE`) could reach any app, so a bot kept out of one cannot make it. */
    callRefusal(bot: AppUser, calls: ReadonlyArray<{ slug: string }>, connected: readonly string[] = []): string | undefined {
      if (!calls.length) return;
      const who = bot.name ?? "this bot";
      if (this.unreadable()) return `Perseva did not run this: the record of which bots may use which connected apps could not be read. Ask the user to open Apps and set who can use each app again.`;
      const kept = this.keptFrom(bot);
      if (!kept.length) return;
      for (const { slug } of calls) {
        if (slug === "COMPOSIO_PROXY_EXECUTE") return `Perseva did not run this: a connected app is kept for other bots, and a call that runs code could reach it. Use the app's own tools, and do not retry.`;
        const app = serviceSlugForCandidates(slug, [...kept, ...connected]) ?? serviceSlugFor(slug) ?? slug.toLowerCase();
        if (kept.includes(app)) return `Perseva did not run this: ${app} is kept for other bots, so ${who} cannot use it. Ask the user to change who can use it in Apps, and do not retry.`;
      }
    },
    /** One sentence for the bot's instructions, so it does not try an app that is not its to use. */
    prompt(bot: AppUser): string {
      const kept = this.unreadable() ? [] : this.keptFrom(bot);
      return kept.length ? ` These connected apps are kept for other bots and are not yours to use: ${kept.join(", ")}.` : "";
    },
  };
}

export type KeptApps = ReturnType<typeof createKeptApps>;
