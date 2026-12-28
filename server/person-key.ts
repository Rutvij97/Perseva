import { createHash } from "node:crypto";

import type { SessionRecord } from "./sessions.ts";

/** A person no owner test accepts (a request made as a service, not by anyone): never a real key, which is a hash. */
export const NOT_THE_OWNER = "not-the-owner";

const hashed = (basis: string) => `p_${createHash("sha256").update(basis).digest("base64url").slice(0, 22)}`;

/** Hashed, so a message or a thread can carry it without handing other members a session id. */
export function personKey(session: Pick<SessionRecord, "id" | "email">): string {
  return hashed(session.email ? `email:${session.email.trim().toLowerCase()}` : `session:${session.id}`);
}

/** Whether the person a stored line names still holds a session that may administer this server. The owner's own
 * devices do; a member who signed in to chat does not, and neither does someone another app relayed. */
export function adminPerson(sessions: ReadonlyArray<Pick<SessionRecord, "id" | "email"> & { scopes: readonly string[] }>, person: string | undefined): boolean {
  return person !== undefined && sessions.some((session) => session.scopes.includes("admin") && personKey(session) === person);
}

/** A person another app relays (the Slack worker's onBehalfOf): the key their own session would have, by email,
 * or one by name when the app knows no email. */
export function relayedPersonKey(person: { email?: string; name?: string }): string {
  return person.email ? personKey({ id: "", email: person.email }) : hashed(`name:${(person.name ?? "").trim()}`);
}
