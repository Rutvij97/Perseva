export type TurnOwner = {
  threadId: string;
  generation: string;
  /** Already reported: Claude settles the follow-up interrupt as exit_before_result, which must not read as a second failure. */
  lazyClaimFailureReported?: boolean;
  computerParkedOn?: string;
};

/** Whole-turn claims on app-managed resources (a desktop, a browser session, a phone), so a screenshot and its click see the same desktop. Not a shell sandbox. */
export class TurnResources {
  private readonly owners = new Map<string, TurnOwner>();
  /** Only turns actually waiting: a lazy claim that failed once and moved on must not block the front. */
  private readonly waiters = new Map<string, TurnOwner[]>();
  private readonly waitStats = new Map<string, { ewmaMs: number; samples: number }>();
  private readonly claimListeners = new Set<(resource: string, owner: TurnOwner) => void>();
  private readonly heldFrom = new Map<string, number>();
  private readonly kept = new Map<string, Kept>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** The conversation whose stopped turn still has first call on this resource, for its next turn. */
  private keptFor(resource: string): Kept | undefined {
    const kept = this.kept.get(resource);
    if (kept && this.now() >= kept.until && !kept.alive()) this.kept.delete(resource);
    return this.kept.get(resource);
  }

  /** The computers this conversation's turn holds stay its own once the turn ends: for `ms`, then for as long as `alive`
   * says the conversation is working again, never past `maxMs`, so two conversations each waiting on what the other
   * keeps cannot wait for good. Its next claim takes the computer ahead of the queue. */
  keep(threadId: string, ms: number, maxMs: number, alive: () => boolean = () => false): void {
    const from = this.now();
    for (const [resource, owner] of this.owners) {
      if (owner.threadId === threadId && resource.startsWith("computer:")) this.kept.set(resource, { threadId, until: from + ms, alive: () => this.now() < from + maxMs && alive() });
    }
  }

  /** How long the current holder has had this resource. */
  heldMs(resource: string): number | undefined {
    const from = this.heldFrom.get(resource);
    return this.owners.has(resource) && from !== undefined ? this.now() - from : undefined;
  }

  /** The resource of this kind ("computer:", "browser:") this turn is queued for. */
  waitingFor(owner: TurnOwner, kind: string): string | undefined {
    for (const [resource, queue] of this.waiters) if (resource.startsWith(kind) && queue.some(waiting => sameOwner(waiting, owner))) return resource;
    return undefined;
  }

  /** Told each time a claim makes a turn a resource's new holder; returns the way to stop listening. */
  onClaim(listener: (resource: string, owner: TurnOwner) => void): () => void {
    this.claimListeners.add(listener);
    return () => { this.claimListeners.delete(listener); };
  }

  startWaiting(resource: string, owner: TurnOwner): number {
    const queue = this.waiters.get(resource);
    if (!queue) {
      this.waiters.set(resource, [owner]);
      return 1;
    }
    const index = queue.findIndex(waiting => sameOwner(waiting, owner));
    if (index >= 0) return index + 1;
    queue.push(owner);
    return queue.length;
  }

  stopWaiting(resource: string, owner: TurnOwner): void {
    const queue = this.waiters.get(resource);
    if (!queue) return;
    const next = queue.filter(waiting => !sameOwner(waiting, owner));
    if (next.length) this.waiters.set(resource, next);
    else this.waiters.delete(resource);
  }

  waitPosition(resource: string, owner: TurnOwner): number | undefined {
    const queue = this.waiters.get(resource);
    if (!queue) return undefined;
    const index = queue.findIndex(waiting => sameOwner(waiting, owner));
    return index < 0 ? undefined : index + 1;
  }

  noteWait(resource: string, waitedMs: number): void {
    if (!Number.isFinite(waitedMs) || waitedMs < 0) return;
    const sample = Math.min(waitedMs, 24 * 60 * 60_000);
    const stats = this.waitStats.get(resource);
    this.waitStats.set(resource, stats
      ? { ewmaMs: stats.ewmaMs + 0.25 * (sample - stats.ewmaMs), samples: stats.samples + 1 }
      : { ewmaMs: sample, samples: 1 });
  }

  waitEstimateMs(resource: string): number | undefined {
    return this.waitStats.get(resource)?.ewmaMs;
  }

  blocker(resource: string, owner: TurnOwner): TurnOwner | undefined {
    const current = this.owners.get(resource);
    return current && !sameOwner(current, owner) ? current : undefined;
  }

  claim(resource: string, owner: TurnOwner): boolean {
    if (this.blocker(resource, owner)) return false;
    const existing = this.owners.get(resource);
    if (existing && sameOwner(existing, owner)) return true;
    const kept = this.keptFor(resource);
    if (kept && kept.threadId !== owner.threadId) return false;
    // A current holder's revalidation never loses its own claim to this queue.
    const queue = this.waiters.get(resource);
    if (!kept && queue?.length && !sameOwner(queue[0]!, owner)) return false;
    this.kept.delete(resource);
    this.stopWaiting(resource, owner);
    this.owners.set(resource, owner);
    this.heldFrom.set(resource, this.now());
    for (const listener of this.claimListeners) listener(resource, owner);
    return true;
  }

  holder(resource: string): TurnOwner | undefined {
    return this.owners.get(resource);
  }

  owns(resource: string, owner: TurnOwner): boolean {
    const current = this.owners.get(resource);
    return Boolean(current && sameOwner(current, owner));
  }

  release(owner: TurnOwner): void {
    for (const [key, queue] of this.waiters) {
      const next = queue.filter(waiting => !sameOwner(waiting, owner));
      if (next.length) this.waiters.set(key, next);
      else this.waiters.delete(key);
    }
    for (const [key, current] of this.owners) {
      if (!sameOwner(current, owner)) continue;
      this.owners.delete(key);
      this.heldFrom.delete(key);
    }
  }

  releaseOne(resource: string, owner: TurnOwner): void {
    if (this.owns(resource, owner)) {
      this.owners.delete(resource);
      this.heldFrom.delete(resource);
    }
    this.stopWaiting(resource, owner);
  }

  free(resource: string): boolean {
    return !this.owners.has(resource) && !this.keptFor(resource);
  }
}

interface Kept {
  threadId: string;
  until: number;
  alive: () => boolean;
}

function sameOwner(a: TurnOwner, b: TurnOwner): boolean {
  return a.threadId === b.threadId && a.generation === b.generation;
}
