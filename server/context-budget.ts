import type { ModelCatalog } from "./contracts.ts";
import { modelContextWindow } from "./model-context-window.ts";

export const DEFAULT_CONTEXT_WINDOW = 128_000;
const positive = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

export function contextWindowFor(model: string | undefined, catalog?: ModelCatalog, reported?: number): number {
  if (positive(reported)) return reported;
  const declared = catalog?.options.find((option) => option.id === model)?.contextWindow;
  if (positive(declared)) return declared;
  const inferred = model ? modelContextWindow(model) : undefined;
  return positive(inferred) ? inferred : DEFAULT_CONTEXT_WINDOW;
}

/** However large the window, a conversation this size is folded: every turn reads all of it again, so history left to
 * fill a million-token window makes each reply slow and dear. `context.compactAt` sets another size. */
export const COMPACT_CEILING_TOKENS = 200_000;

/** A "meter" reading (an ACP agent's own usage_update) is shown, and never times compaction against the window: such
 * an agent sheds context near its own limit by itself. `meterReading` is the one use Perseva makes of it. */
export function compactionReading<T>(capabilities: { contextReading?: "meter" } | undefined, reading: T | undefined): T | undefined {
  return capabilities?.contextReading === "meter" ? undefined : reading;
}

/** A meter-only engine's own count, for the size ceiling alone: far below a large window's limit the agent will not
 * shed anything, and the conversation is already slow. */
export function meterReading(capabilities: { contextReading?: "meter" } | undefined, reading: { tokens?: number; window?: number } | undefined): number | undefined {
  return capabilities?.contextReading === "meter" && positive(reading?.tokens) ? reading.tokens : undefined;
}

/** The size a meter reading must reach: `context.compactAt` as a token count, or as a share of the window the agent
 * itself reported, else the ceiling. */
export function meterBudget(compactAt?: number, window?: number): number {
  if (!positive(compactAt)) return COMPACT_CEILING_TOKENS;
  if (compactAt >= 1) return Math.floor(compactAt);
  return positive(window) ? Math.max(1, Math.floor(window * compactAt)) : COMPACT_CEILING_TOKENS;
}

/** One reading as compaction takes it: `measurement` for an engine Perseva times against its window, `meter` for one it
 * holds to the ceiling alone, and `counted`, the engine's own count where the decision rests on it (a measurement
 * always, a meter only once it is at its ceiling). Where it rests on an estimate from the conversation's text,
 * `counted` is absent: the session is then not known to be any larger than the conversation. */
export function compactionReadings<T extends { tokens?: number; window?: number }>(capabilities: { contextReading?: "meter" } | undefined, reading: T | undefined, compactAt?: number) {
  const measurement = compactionReading(capabilities, reading), meterTokens = meterReading(capabilities, reading), budget = meterBudget(compactAt, reading?.window);
  return { measurement, meter: { meterTokens, meterBudget: budget }, counted: positive(measurement?.tokens) ? measurement.tokens : positive(meterTokens) && meterTokens >= budget ? meterTokens : undefined };
}

/** Leave headroom even for a small local model: an 8k floor would make compaction unreachable on an 8k window. */
export function compactBudget(window: number, compactAt?: number, nativeCompactAt?: number): number {
  if (!positive(window)) throw new Error("invalid model context window");
  const configured = positive(compactAt) ? (compactAt < 1 ? window * compactAt : compactAt) : Math.min(window * 0.8, COMPACT_CEILING_TOKENS);
  return Math.max(1, Math.floor(Math.min(configured, window * 0.9, positive(nativeCompactAt) ? nativeCompactAt * 0.9 : Infinity)));
}

export function shouldCompact(input: { contextTokens?: number; estimatedBytes: number; budget: number; floor?: number; window: number; nativeCompactAt?: number;
  /** A meter-only engine's own count and the size it must reach (`meterReading`, `meterBudget`). */
  meterTokens?: number; meterBudget?: number }): boolean {
  // A session that still read this large right after it was rebuilt cannot be made smaller by folding again: it must
  // grow by a quarter first, or every turn would start another session and summarise another exchange.
  const regrown = (budget: number) => positive(input.floor) ? Math.max(budget, input.floor * 1.25) : budget;
  if (positive(input.meterTokens) && positive(input.meterBudget) && input.meterTokens >= regrown(input.meterBudget)) return true;
  // Summed input across tool rounds is NOT a context-window measurement.
  const size = positive(input.contextTokens) ? input.contextTokens : Math.ceil(input.estimatedBytes / 4);
  // Regrowth never passes a known provider-native compaction boundary.
  const threshold = Math.min(compactBudget(input.window, input.window, input.nativeCompactAt), regrown(input.budget));
  return size >= threshold;
}

/** The size a rebuilt session starts at, taken from the first reading the engine gives after the rebuild. Taken any
 * later (after the whole first turn has run) it holds everything that turn read and wrote, and the size the session must
 * regrow to before it is folded again climbs with every long turn: a conversation then runs at several times the
 * ceiling. Undefined when there is nothing to record: no rebuild yet, a floor already taken, or no reading. */
export function floorFromFirstReading(task: { appliedCompactionId?: string; contextFloor?: number } | undefined, tokens: number | undefined): number | undefined {
  return task?.appliedCompactionId !== undefined && task.contextFloor === undefined && positive(tokens) ? tokens : undefined;
}
