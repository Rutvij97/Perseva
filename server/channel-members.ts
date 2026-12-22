/** The bots a channel is asked to hold: each must exist, at least one must be active, and a bot named twice counts once. */
export function checkedChannelMembers(value: unknown, bot: (id: string) => { hidden?: boolean } | null | undefined): { ok: true; memberIds: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: "memberIds must be a list of bot IDs" };
  const invalidIndex = value.findIndex((id) => typeof id !== "string" || !id.trim() || !bot(id));
  if (invalidIndex !== -1) return { ok: false, error: `unknown channel member: ${String(value[invalidIndex])}` };
  const memberIds = [...new Set(value as string[])];
  if (!memberIds.length) return { ok: false, error: "a channel needs at least one bot" };
  if (memberIds.every((id) => bot(id)?.hidden)) return { ok: false, error: "a channel needs at least one active bot — every member given is archived" };
  return { ok: true, memberIds };
}
