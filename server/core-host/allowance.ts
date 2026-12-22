// Copyright (c) 2026 the Perseva authors.
// How much of a provider's allowance an engine has used, for the governor. Admission is decided at once, and the
// provider is asked over the network: so the answer here is the last one heard, renewed in the background.
import type { PlanProviderRow, PlanUsageReport, PlanWindow } from "../plan-usage.ts";

export const ALLOWANCE_REFRESH_MS = 5 * 60_000;
/** A reading older than this says nothing about now: the governor is told the allowance is unknown. */
export const ALLOWANCE_STALE_MS = 30 * 60_000;

export interface AllowanceReaderDeps {
  /** The engine instance a bot runs on. */
  instanceOf(botId: string): string | undefined;
  /** The plan usage of every instance that reports one. */
  load(): Promise<PlanUsageReport>;
  now?: () => number;
  log?: (line: string) => void;
}

export interface AllowanceReader {
  /** The used part, 0 to 1, of the fullest window of the bot's engine; undefined when it is not known. */
  used(botId: string): number | undefined;
  /** Asks the providers now; resolves when the answer is in. */
  refresh(): Promise<void>;
}

const usedOf = (window: PlanWindow): number | null => (window.available && typeof window.usedPercent === "number" && Number.isFinite(window.usedPercent) ? window.usedPercent : null);

/** The used part of a provider's fullest window, 0 to 1; null when it reports none. */
export function allowanceUsedOf(row: Pick<PlanProviderRow, "ok" | "fiveHour" | "weekly">): number | null {
  if (!row.ok) return null;
  const windows = [usedOf(row.fiveHour), usedOf(row.weekly)].filter((used): used is number => used !== null);
  return windows.length ? Math.min(1, Math.max(0, Math.max(...windows) / 100)) : null;
}

export function createAllowanceReader(deps: AllowanceReaderDeps): AllowanceReader {
  const now = deps.now ?? Date.now;
  const known = new Map<string, { used: number; at: number }>();
  let asked = Number.NEGATIVE_INFINITY;
  let asking: Promise<void> | null = null;

  const refresh = (): Promise<void> => {
    if (asking) return asking;
    asked = now();
    asking = (async () => {
      try {
        const report = await deps.load();
        const at = now();
        for (const row of report.providers) {
          const used = allowanceUsedOf(row);
          if (used === null) known.delete(row.id); else known.set(row.id, { used, at });
        }
      } catch (error) {
        deps.log?.(`[allowance] could not be read: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        asking = null;
      }
    })();
    return asking;
  };

  return {
    used(botId) {
      if (now() - asked >= ALLOWANCE_REFRESH_MS) void refresh();
      const instance = deps.instanceOf(botId);
      const reading = instance ? known.get(instance) : undefined;
      return reading && now() - reading.at < ALLOWANCE_STALE_MS ? reading.used : undefined;
    },
    refresh,
  };
}
