// Whether the product-updates email question of the first run was answered here, so it is asked once.
const GATE_KEY = "omb-email-gate";

export function emailGateDone(): boolean {
  // With storage blocked the getter itself throws, and an answer could not be kept: the question is not asked.
  try { return Boolean(localStorage.getItem(GATE_KEY)); } catch { return true; }
}

export function setEmailGateDone(status: "submitted" | "skipped") {
  try { localStorage.setItem(GATE_KEY, status); } catch { /* asked again next time */ }
}
