import type { AutoVmClaimSlot } from "./auto-vm-claims.ts";
import { computerBusyDetail, type ComputerHolder } from "./computer-wait.ts";
import { controlBusy } from "./control-client.ts";
import type { TurnOwner, TurnResources } from "./turn-resources.ts";

/** How long a conversation stopped so the person's message is read keeps first call on its computer before its next turn starts. */
export const KEEP_COMPUTER_MS = 2 * 60_000;
export const KEEP_COMPUTER_MAX_MS = 10 * 60_000;

type Asker = { botId: string; threadId: string; generation: string };

export interface ComputerSharingDeps<Target extends { key: string }> {
  slot(threadId: string): Pick<AutoVmClaimSlot, "owner" | "localVm" | "targetKey" | "lazy" | "claimed" | "failed"> | undefined;
  /** The turn leasing this bot's own desktop; nobody when the conversation would use a desktop that other bots use too. */
  lease(botId: string, threadId: string): { threadId: string; botId: string } | null;
  target(threadId: string): Target | undefined;
  resources: Pick<TurnResources, "waitingFor" | "blocker" | "heldMs">;
  /** The holder's name and task, only where the asking conversation may read that one. */
  holder(owner: TurnOwner, askerThreadId: string): ComputerHolder | undefined;
}

/** One bot's own desktop, several of its conversations: the screen belongs to one turn at a time, and a shell command
 * needs no screen. A command never runs beside another bot's turn, nor on a desktop no turn has brought up. */
export function createComputerSharing<Target extends { key: string }>(deps: ComputerSharingDeps<Target>) {
  const running = new Map<string, number>();

  const besideHolder = (asker: Asker): Target | undefined => {
    const mine = deps.slot(asker.threadId);
    if (!mine?.localVm || mine.claimed || mine.failed || mine.owner.generation !== asker.generation) return undefined;
    const holder = deps.lease(asker.botId, asker.threadId);
    if (!holder || holder.threadId === asker.threadId || holder.botId !== asker.botId) return undefined;
    const theirs = deps.slot(holder.threadId);
    if (!theirs || theirs.failed || (theirs.lazy && !theirs.claimed)) return undefined;
    const target = deps.target(holder.threadId);
    return target && target.key === mine.targetKey ? target : undefined;
  };

  return {
    /** The desktop a shell command from this turn may run on while another conversation of its bot holds the screen. */
    shellVm: besideHolder,

    /** A command is running on this desktop, so it must not be put to sleep. */
    shellRunning: (key: string): boolean => (running.get(key) ?? 0) > 0,

    /** How many desktops have a command running. */
    shellsRunning: (): number => running.size,

    async runShell<T>(key: string, work: () => Promise<T>): Promise<T> {
      running.set(key, (running.get(key) ?? 0) + 1);
      try {
        return await work();
      } finally {
        const left = (running.get(key) ?? 1) - 1;
        if (left > 0) running.set(key, left);
        else running.delete(key);
      }
    },

    /** What a screen call hears while it is queued for the computer: behind the turn that has it, or behind a conversation it is kept for. */
    queuedText(asker: Asker): string | undefined {
      const owner = { threadId: asker.threadId, generation: asker.generation };
      const resource = deps.resources.waitingFor(owner, "computer:");
      if (!resource) return undefined;
      const blocker = deps.resources.blocker(resource, owner);
      if (!blocker) return controlBusy("");
      return controlBusy(computerBusyDetail(deps.holder(blocker, asker.threadId), deps.resources.heldMs(resource), besideHolder(asker) !== undefined));
    },
  };
}
