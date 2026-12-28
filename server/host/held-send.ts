import type { OutboundHold, OutboundHoldBot } from "../outbound-hold.ts";

export interface HeldSendDeps {
  bot(id: string): OutboundHoldBot | undefined | null;
  hold(): OutboundHold;
  /** A turn something outside started (a webhook, an app event, incoming mail). Not one a person started in a conversation that read mail earlier. */
  confined(threadId: string): boolean;
  /** Whether the turn runs at Full access, read again at dispatch. */
  full(botId: string, threadId: string): boolean;
}

export type HeldSendAnswer = { ok: true } | { ok: false; text: string };

/**
 * One of the app's own senders (built-in Email), put through the bot's "sending on your behalf" rule exactly as a
 * connected app's send is: the card, the wait for the person, and the check again just before it goes.
 * A turn something outside started always asks, whatever the bot's rule: nobody chose to start it.
 */
export function createHeldSend(deps: HeldSendDeps) {
  return async (botId: string, threadId: string, tool: string, args: Record<string, unknown>, active: () => boolean): Promise<HeldSendAnswer> => {
    const asks = deps.confined(threadId);
    const live = (): OutboundHoldBot | undefined | null => { const bot = deps.bot(botId); return bot && asks ? { ...bot, outbound: { policy: "ask" } } : bot; };
    const free = (): boolean => !asks && deps.full(botId, threadId);
    const bot = live();
    if (!bot) return { ok: false, text: "This bot no longer exists." };
    const fullAccess = free();
    const held = await deps.hold().hold({ bot, threadId, tool, calls: [{ slug: tool, arguments: args }], opaque: false, fullAccess, active });
    if (!held.ok) return held;
    try { deps.hold().beforeDispatch({ bot: live() ?? bot, threadId, tool, opaque: false, fullAccess: fullAccess && free(), approved: held.approved }); }
    catch (error) { return { ok: false, text: error instanceof Error ? error.message : String(error) }; }
    return { ok: true };
  };
}
