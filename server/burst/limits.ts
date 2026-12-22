// How much of a burst runs: enforced here, on the server, whatever a card or a bot asks.
export interface BurstLimits {
  /** Burst threads running at once across this server. */
  parallel: number;
  /** Tasks in one burst; a longer list is cut to this. */
  maxTasks: number;
}

const MAX_TASKS = 200;

/** A burst runs on the machine's own compute. `config.json` `burst.maxParallel` changes how many run at once. */
export const DEFAULT_PARALLEL = 10;

export function burstLimits(maxParallel: number | undefined): BurstLimits {
  return { parallel: maxParallel ?? DEFAULT_PARALLEL, maxTasks: MAX_TASKS };
}
