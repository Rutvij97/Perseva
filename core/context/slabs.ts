// Copyright (c) 2026 the Perseva authors.

export interface Slab {
  /** Most history plus retrieved memory, in tokens, a turn at this slab sends. */
  ceilingTokens: number;
  /** Most retrieved memory, in characters, a turn at this slab may add. */
  memoryChars: number;
}

const CEILINGS_K = [5, 6, 7.5, 9, 11, 13, 16, 19, 23, 28, 34, 41, 50, 60, 72, 87, 105, 126, 152, 183, 220, 265, 320, 400];

function memoryFor(ceilingK: number): number {
  const raw = 570 * ceilingK ** 0.78;
  const step = raw < 10_000 ? 500 : raw < 30_000 ? 1_000 : 2_000;
  return Math.round(raw / step) * step;
}

/** Starting values, tuned on the bench: how much is sent to the model, from small to the ceiling. Slab numbers are 1-based. */
export const SLABS: readonly Slab[] = CEILINGS_K.map((k) => ({ ceilingTokens: k * 1_000, memoryChars: memoryFor(k) }));

export const BASE_MEMORY_CHARS = 2_000;

const clampSlab = (n: number) => Math.min(SLABS.length, Math.max(1, Math.round(n)));
export const slab = (n: number): Slab => SLABS[clampSlab(n) - 1]!;

/** The lowest slab that holds this much with the given headroom. */
export function slabFor(varyingTokens: number, headroom = 0): number {
  const needed = varyingTokens * (1 + headroom);
  const index = SLABS.findIndex((s) => s.ceilingTokens >= needed);
  return index === -1 ? SLABS.length : index + 1;
}
/** What a turn may add from memory: the base with no signal, half the slab's column with one, all of it with two or more. */
export function memoryBudget(slabNumber: number, signals: number, base = BASE_MEMORY_CHARS): number {
  const column = slab(slabNumber).memoryChars;
  if (signals <= 0) return Math.min(base, column);
  if (signals === 1) return Math.max(Math.min(base, column), Math.round(column / 2));
  return column;
}
