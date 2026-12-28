export const PRESENCE_MIN_INTERVAL_MS = 60_000;

/** The open chat lets the server get it ready to answer. */
export function presenceBody(timeZone: string, threadId?: string): { source: "desktop"; timeZone?: string; threadId?: string } {
  return { source: "desktop", ...(timeZone ? { timeZone } : {}), ...(threadId ? { threadId } : {}) };
}

export function duePing(lastAt: number | null, now: number): boolean {
  return lastAt === null || now - lastAt >= PRESENCE_MIN_INTERVAL_MS;
}


export function openTarget(answer: unknown): { botId: string; threadId: string } | null {
  if (!answer || typeof answer !== "object") return null;
  const open = (answer as { open?: unknown }).open;
  if (!open || typeof open !== "object") return null;
  const { botId, threadId } = open as { botId?: unknown; threadId?: unknown };
  return typeof botId === "string" && typeof threadId === "string" && botId && threadId ? { botId, threadId } : null;
}
