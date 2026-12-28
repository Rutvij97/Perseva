// Where a project's conversation works. A project keeps its own browsers and computers: one of each that its bots share,
// so a sign-in made once serves them all, and one of each for every bot on it. None of them is another project's, and
// none is the bot's own from outside the project: what a bot is signed in to in one project is never met in another.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { writeFileAtomic } from "./atomic.ts";
import { keepDamagedState } from "./damaged-state.ts";

/** `scope` names the project (or, for a conversation whose project can no longer be read, that conversation alone).
 * `shared`: the turn works in what the project's bots share, not in this bot's own. */
export interface ProjectPlace { scope: string; shared: boolean }

const short = (scope: string): string => createHash("sha256").update(scope).digest("hex").slice(0, 16);

/** What a project adds to the name of a browser used in it: a fixed 23 characters, as an audience's suffix is. */
export function projectBrowserSuffix(place: ProjectPlace | null | undefined): string {
  return place ? `--proj-${short(place.scope)}` : "";
}

/** The profile the project's bots share, in place of the bot's own; null where the turn works in the bot's own. */
export function projectSharedBrowser(place: ProjectPlace | null | undefined): string | null {
  return place?.shared ? `proj-${short(place.scope)}` : null;
}

/** Whose computer a turn works on, as the name its container, home folder and viewer are derived from. Outside a
 * project it is the bot's id, as it always was, so no existing computer changes its name. */
export function projectComputerOwner(botId: string, place: ProjectPlace | null | undefined): string {
  if (!place) return botId;
  return place.shared ? `project:${place.scope}` : `project:${place.scope}:bot:${botId}`;
}

export interface ProjectComputer { owner: string; scope: string; botId?: string }

/** The computers projects have been given, kept on disk: a computer's name is a digest, so only this list can say whose
 * a container is when its bot or its project goes. Added to when a turn is first given one; never guessed. */
export function createProjectComputers(file: string) {
  let known: ProjectComputer[] = [];
  try {
    const stored = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (Array.isArray(stored)) {
      known = stored.filter((one): one is ProjectComputer => Boolean(one) && typeof (one as ProjectComputer).owner === "string"
        && typeof (one as ProjectComputer).scope === "string" && ((one as ProjectComputer).botId === undefined || typeof (one as ProjectComputer).botId === "string"));
    }
  } catch { keepDamagedState(file); /* none yet, or none that can be read: a computer is listed again the next time a turn is given it */ }
  const save = () => writeFileAtomic(file, `${JSON.stringify(known, null, 2)}\n`, { mode: 0o600 });
  return {
    /** The owner name for this turn's computer, remembered the first time it is asked for. */
    owner(botId: string, place: ProjectPlace | null | undefined): string {
      const owner = projectComputerOwner(botId, place);
      if (place && !known.some((one) => one.owner === owner)) {
        known = [...known, { owner, scope: place.scope, ...(place.shared ? {} : { botId }) }];
        try { save(); } catch (error) { console.warn(`[computer] could not record a project's computer: ${error instanceof Error ? error.message : String(error)}`); }
      }
      return owner;
    },
    all: (): readonly ProjectComputer[] => known,
    /** A bot's own computers in every project. A project's shared one is not any bot's. */
    ofBot: (botId: string): readonly ProjectComputer[] => known.filter((one) => one.botId === botId),
    ofScope: (scope: string): readonly ProjectComputer[] => known.filter((one) => one.scope === scope),
    forget(owners: readonly string[]): void {
      const next = known.filter((one) => !owners.includes(one.owner));
      if (next.length === known.length) return;
      known = next;
      try { save(); } catch { /* listed again is harmless: its container is gone and its status reads as missing */ }
    },
  };
}
