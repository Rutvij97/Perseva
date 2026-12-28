// Read before main.tsx's first-paint writes: applySkin stamps psv-skin on every boot.
const PRIOR_RUN_KEYS = ["psv-skin", "psv-installed", "psv-email-gate", "psv-drafts", "psv-show-threads"];

export function hasPriorRun(store: Pick<Storage, "getItem"> | undefined): boolean {
  try {
    return PRIOR_RUN_KEYS.some((key) => store?.getItem(key) != null);
  } catch {
    return false;
  }
}
