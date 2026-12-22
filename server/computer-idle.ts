const MAX_RETRY_MS = 60 * 60_000;
const BUSY_CHECKS_PER_WINDOW = 10;

/** Stops a computer this server started once it has had a full quiet window and is not busy; activity renews the window.
 * While busy it looks again ten times a window, and the first look that finds it quiet starts a full window.
 * With an early window (shorter than the full one) `suspend` is first called "early", for a step that costs nothing to
 * undo such as freezing; answering "later" has it called again when the full window is up. */
export type IdleStage = "early" | "full";
export class ComputerIdleTimer {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastActivityAt = 0;
  private failures = 0;
  private busySeen = false;
  /** Bumped by every cancel, so a stop still in flight from an earlier window neither re-arms nor reports. */
  private generation = 0;
  private idleMs: number;
  private readonly isBusy: () => boolean;
  private readonly suspend: (stage: IdleStage) => Promise<void | "busy" | "later">;
  private readonly earlyMs: number | undefined;
  private readonly onFailure?: (error: unknown, retryInMs: number) => void;

  /** `suspend` answers "busy" when work arrived after `isBusy` said no; a throw is retried one window later, then two, four, at most an hour apart. */
  constructor(
    idleMs: number,
    isBusy: () => boolean,
    suspend: (stage: IdleStage) => Promise<void | "busy" | "later">,
    onFailure?: (error: unknown, retryInMs: number) => void,
    earlyMs?: number,
  ) {
    this.earlyMs = earlyMs === undefined ? undefined : checkedIdleMs(earlyMs);
    this.idleMs = checkedIdleMs(idleMs);
    this.isBusy = isBusy;
    this.suspend = suspend;
    this.onFailure = onFailure;
  }

  touch(): void {
    this.lastActivityAt = Date.now();
    this.failures = 0;
    this.busySeen = false;
    this.arm(this.firstMs());
  }

  /** The first wait after activity: the early window where there is one and it is the shorter. */
  private firstMs(): number {
    return this.earlyMs !== undefined && this.earlyMs < this.idleMs ? this.earlyMs : this.idleMs;
  }

  cancel(): void {
    this.generation += 1;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  setIdleMs(idleMs: number): void {
    this.idleMs = checkedIdleMs(idleMs);
    if (!this.timer) return;
    const quiet = Date.now() - this.lastActivityAt;
    this.arm(Math.max(0, (quiet < this.firstMs() ? this.firstMs() : this.idleMs) - quiet));
  }

  private arm(delayMs: number): void {
    this.cancel();
    this.timer = setTimeout(() => void this.expire(), delayMs);
    this.timer.unref?.();
  }

  private async expire(): Promise<void> {
    this.timer = null;
    if (this.isBusy()) {
      this.busySeen = true;
      this.arm(this.idleMs / BUSY_CHECKS_PER_WINDOW);
      return;
    }
    if (this.busySeen) {
      this.touch();
      return;
    }
    const generation = this.generation;
    try {
      const quiet = Date.now() - this.lastActivityAt;
      const outcome = await this.suspend(quiet < this.idleMs ? "early" : "full");
      if (generation !== this.generation) return;
      if (outcome === "busy") this.touch();
      else if (outcome === "later") this.arm(Math.max(1_000, this.lastActivityAt + this.idleMs - Date.now()));
    } catch (error) {
      if (generation !== this.generation) return;
      this.failures += 1;
      const retryInMs = Math.min(this.idleMs * 2 ** (this.failures - 1), Math.max(this.idleMs, MAX_RETRY_MS));
      this.onFailure?.(error, retryInMs);
      this.arm(retryInMs);
    }
  }
}

function checkedIdleMs(idleMs: number): number {
  if (!Number.isFinite(idleMs) || idleMs <= 0) throw new Error("A computer idle window must be positive");
  return idleMs;
}
