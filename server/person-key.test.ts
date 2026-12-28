import { expect, it } from "vitest";

import { adminPerson, personKey, relayedPersonKey } from "./person-key.ts";

it("takes a line's sender for the owner only while a session of theirs may administer the server", () => {
  const owner = { id: "s-owner", scopes: ["admin", "client"] };
  const member = { id: "s-member", email: "member@example.com", scopes: ["client"] };
  const sessions = [owner, member];
  expect(adminPerson(sessions, personKey(owner))).toBe(true);
  expect(adminPerson(sessions, personKey(member))).toBe(false);
  // Someone another app relayed has no session here at all, and neither has an owner whose device was revoked.
  expect(adminPerson(sessions, relayedPersonKey({ name: "Sam" }))).toBe(false);
  expect(adminPerson([member], personKey(owner))).toBe(false);
  expect(adminPerson(sessions, undefined)).toBe(false);
});
