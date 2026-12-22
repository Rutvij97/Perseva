// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import {
  accept, addComment, authenticate, changeShare, CHOICES, choiceOf, commentsOf, COMMENTS_PER_HOUR, COMMENTS_PER_SHARE, emptyAccess, endSessions, invite, isEmail, INVITATION_MS, markSeen, mayChat, newLink, personKey, removePerson, revokeShare,
  SEEN_EVERY_MS, SESSION_MS, shareOf, sharesOf, type AccessPorts, type AccessState, type InviteInput, type Result,
} from "./access.ts";

function ports(): AccessPorts {
  let n = 0;
  // A stand-in hash that, like a real one, does not contain what it hashed.
  return { hash: (text) => `h${[...text].reverse().join("")}`.padEnd(30, "0"), newId: () => `id${++n}`, newToken: () => `secret-${++n}` };
}
const ok = <T>(result: Result<T>) => {
  if (!result.ok) throw new Error(`${result.error}: ${result.message}`);
  return result;
};
const input = (patch: Partial<InviteInput> = {}): InviteInput => ({ email: "Ana@Client.test", botId: "b1", conversationId: "room-1", room: true, choice: "view-comment", ...patch });

describe("the four choices", () => {
  it("are view, comment, view and comment, and chat, which always includes view", () => {
    expect(Object.keys(CHOICES)).toEqual(["view", "comment", "view-comment", "chat"]);
    expect(CHOICES.chat).toEqual({ view: true, comment: false, chat: true });
    expect(CHOICES.comment).toEqual({ view: false, comment: true, chat: false });
    for (const choice of Object.keys(CHOICES) as (keyof typeof CHOICES)[]) expect(choiceOf(CHOICES[choice])).toBe(choice);
    expect(choiceOf({ view: false, comment: false, chat: true })).toBeUndefined();
  });
});

describe("inviting", () => {
  it("makes the person, the share and a single-use link, and keeps only the link's hash", () => {
    const p = ports();
    const made = ok(invite(emptyAccess(), input({ name: " Ana " }), 1_000, p));
    expect(made.person).toMatchObject({ email: "ana@client.test", name: "Ana", invitedAt: 1_000 });
    expect(made.person.key).toBe(personKey("ANA@client.test", p));
    expect(made.share).toMatchObject({ person: made.person.key, conversationId: "room-1", room: true, can: CHOICES["view-comment"], showToolActivity: false });
    expect(made.invitation.expiresAt).toBe(1_000 + INVITATION_MS);
    expect(JSON.stringify(made.state)).not.toContain(made.token);
    expect(made.state.invitations[0]!.tokenHash).toBe(p.hash(made.token));
  });

  it("refuses a bad address, an unknown choice, and chat anywhere but a room made for the client", () => {
    const p = ports();
    expect(invite(emptyAccess(), input({ email: "not an address" }), 1, p)).toMatchObject({ ok: false, error: "bad-email" });
    expect(invite(emptyAccess(), input({ choice: "edit" as never }), 1, p)).toMatchObject({ ok: false, error: "bad-choice" });
    expect(invite(emptyAccess(), input({ choice: "chat", room: false }), 1, p)).toMatchObject({ ok: false, error: "chat-needs-room" });
    expect(invite(emptyAccess(), input({ choice: "view", room: false }), 1, p).ok).toBe(true);
  });

  it("inviting the same person again to the same conversation changes that share and replaces the unused link", () => {
    const p = ports();
    const first = ok(invite(emptyAccess(), input(), 1, p));
    const second = ok(invite(first.state, input({ choice: "chat" }), 2, p));
    expect(second.state.people).toHaveLength(1);
    expect(second.state.shares).toHaveLength(1);
    expect(second.share).toMatchObject({ id: first.share.id, can: CHOICES.chat, createdAt: 1, changedAt: 2 });
    expect(second.state.invitations).toHaveLength(1);
    expect(accept(second.state, first.token, 3, p)).toMatchObject({ ok: false });
    const other = ok(invite(second.state, input({ conversationId: "room-2" }), 4, p));
    expect(sharesOf(other.state, other.person.key).map((share) => share.conversationId).sort()).toEqual(["room-1", "room-2"]);
  });

  it("inviting a client again keeps the tools the owner switched off in their room", () => {
    const p = ports();
    const first = ok(invite(emptyAccess(), input({ choice: "chat" }), 1, p));
    const limited = ok(changeShare(first.state, first.share.id, { off: ["web"] }, 2));
    const again = ok(invite(limited.state, input({ choice: "chat" }), 3, p));
    expect(again.share).toMatchObject({ id: first.share.id, off: ["web"] });
  });
});

describe("signing in by the link", () => {
  it("works once, and gives a session whose token is kept only as a hash", () => {
    const p = ports();
    const made = ok(invite(emptyAccess(), input(), 1, p));
    const signed = ok(accept(made.state, made.token, 5, p));
    expect(signed.person.joinedAt).toBe(5);
    expect(signed.session.expiresAt).toBe(5 + SESSION_MS);
    expect(JSON.stringify(signed.state)).not.toContain(signed.token);
    expect(accept(signed.state, made.token, 6, p)).toEqual({ ok: false, error: "not-allowed", message: "This link is not valid any more. Ask for a new one." });
  });

  it("answers an expired link, an unknown link and a removed person's link in the same words", () => {
    const p = ports();
    const made = ok(invite(emptyAccess(), input(), 1, p));
    const same = { ok: false, error: "not-allowed", message: "This link is not valid any more. Ask for a new one." };
    expect(accept(made.state, made.token, 1 + INVITATION_MS, p)).toEqual(same);
    expect(accept(made.state, "guess", 2, p)).toEqual(same);
    expect(accept(ok(removePerson(made.state, made.person.key, 2)).state, made.token, 3, p)).toEqual(same);
  });
});

describe("a session", () => {
  function signedIn() {
    const p = ports();
    const made = ok(invite(emptyAccess(), input(), 1, p));
    const signed = ok(accept(made.state, made.token, 2, p));
    return { p, made, signed, state: signed.state as AccessState };
  }

  it("names its person while it is good, and nobody for a wrong, expired or revoked token", () => {
    const { p, signed, state } = signedIn();
    expect(authenticate(state, signed.token, 3, p)!.person.email).toBe("ana@client.test");
    expect(authenticate(state, "guess", 3, p)).toBeNull();
    expect(authenticate(state, "", 3, p)).toBeNull();
    expect(authenticate(state, signed.token, 2 + SESSION_MS, p)).toBeNull();
    expect(authenticate(ok(removePerson(state, signed.person.key, 4)).state, signed.token, 5, p)).toBeNull();
  });

  it("slides its life while used, writing at most once an hour", () => {
    const { p, signed, state } = signedIn();
    expect(authenticate(state, signed.token, 2 + 30 * 60_000, p)!.state).toBe(state);
    const later = authenticate(state, signed.token, 2 + 2 * 60 * 60_000, p)!;
    expect(later.state).not.toBe(state);
    expect(later.session.expiresAt).toBe(2 + 2 * 60 * 60_000 + SESSION_MS);
  });
});

describe("shares", () => {
  it("are all a person has: another person's share does not exist for them", () => {
    const p = ports();
    const ana = ok(invite(emptyAccess(), input(), 1, p));
    const raj = ok(invite(ana.state, input({ email: "raj@other.test", conversationId: "room-9" }), 2, p));
    expect(sharesOf(raj.state, ana.person.key).map((share) => share.conversationId)).toEqual(["room-1"]);
    expect(shareOf(raj.state, ana.person.key, raj.share.id)).toBeUndefined();
    expect(shareOf(raj.state, raj.person.key, raj.share.id)!.conversationId).toBe("room-9");
  });

  it("can be changed between the four choices at any time, but never to chat outside a room", () => {
    const p = ports();
    const made = ok(invite(emptyAccess(), input({ room: false, choice: "view" }), 1, p));
    expect(ok(changeShare(made.state, made.share.id, { choice: "comment", showToolActivity: true }, 2)).share).toMatchObject({ can: CHOICES.comment, showToolActivity: true, changedAt: 2 });
    expect(changeShare(made.state, made.share.id, { choice: "chat" }, 2)).toMatchObject({ ok: false, error: "chat-needs-room" });
    expect(changeShare(made.state, "nope", { choice: "view" }, 2)).toMatchObject({ ok: false, error: "unknown-share" });
  });

  it("a room can be kept from the web, from writing files, or both, and given them back; a share that is no room has none to keep", () => {
    const p = ports();
    const room = ok(invite(emptyAccess(), input(), 1, p));
    expect(room.share.off).toBeUndefined();
    const noWeb = ok(changeShare(room.state, room.share.id, { off: ["web"] }, 2));
    expect(noWeb.share).toMatchObject({ off: ["web"], changedAt: 2 });
    const both = ok(changeShare(noWeb.state, room.share.id, { off: ["files", "web", "files"] }, 3));
    expect(both.share.off).toEqual(["web", "files"]);
    expect(ok(changeShare(both.state, room.share.id, { choice: "view" }, 4)).share.off, "another change leaves it as it was").toEqual(["web", "files"]);
    const none = ok(changeShare(both.state, room.share.id, { off: [] }, 5));
    expect("off" in none.share).toBe(false);
    expect(changeShare(room.state, room.share.id, { off: ["shell" as never] }, 2)).toMatchObject({ ok: false, error: "bad-tool" });
    const plain = ok(invite(emptyAccess(), input({ room: false, choice: "view" }), 1, p));
    expect(changeShare(plain.state, plain.share.id, { off: ["web"] }, 2)).toMatchObject({ ok: false, error: "not-a-room" });
  });

  it("a revoked share is gone for its holder at once", () => {
    const p = ports();
    const made = ok(invite(emptyAccess(), input(), 1, p));
    const revoked = ok(revokeShare(made.state, made.share.id, 2));
    expect(sharesOf(revoked.state, made.person.key)).toEqual([]);
    expect(revokeShare(revoked.state, made.share.id, 3)).toMatchObject({ ok: false, error: "unknown-share" });
  });

  it("removing a person ends their sessions, their links and their shares together", () => {
    const p = ports();
    const made = ok(invite(emptyAccess(), input(), 1, p));
    const signed = ok(accept(made.state, made.token, 2, p));
    const removed = ok(removePerson(signed.state, made.person.key, 3));
    expect(sharesOf(removed.state, made.person.key)).toEqual([]);
    expect(removed.state.sessions.every((session) => session.revokedAt === 3)).toBe(true);
    expect(removePerson(removed.state, made.person.key, 4)).toMatchObject({ ok: false, error: "unknown-person" });
    const back = ok(invite(removed.state, input(), 5, p));
    expect(back.person.removedAt).toBeUndefined();
    expect(authenticate(back.state, signed.token, 6, p)).toBeNull();
  });
});

describe("comments and chat", () => {
  it("a comment is kept for the team where the share allows it, and the client reads only their own", () => {
    const p = ports();
    const ana = ok(invite(emptyAccess(), input(), 1, p));
    const raj = ok(invite(ana.state, input({ email: "raj@other.test" }), 2, p));
    const noted = ok(addComment(raj.state, ana.share, "  Please use the March figures. ", 3, p));
    const both = ok(addComment(noted.state, raj.share, "Raj's note", 4, p));
    expect(commentsOf(both.state, ana.share).map((comment) => comment.text)).toEqual(["Please use the March figures."]);
    expect(commentsOf(both.state, raj.share).map((comment) => comment.text)).toEqual(["Raj's note"]);
  });

  it("refuses a comment where it is not allowed, an empty one and one too long", () => {
    const p = ports();
    const viewOnly = ok(invite(emptyAccess(), input({ choice: "view" }), 1, p));
    expect(addComment(viewOnly.state, viewOnly.share, "hello", 2, p)).toMatchObject({ ok: false, error: "not-allowed" });
    const made = ok(invite(emptyAccess(), input(), 1, p));
    expect(addComment(made.state, made.share, "  ", 2, p)).toMatchObject({ ok: false, error: "empty" });
    expect(addComment(made.state, made.share, "x".repeat(4_001), 2, p)).toMatchObject({ ok: false, error: "too-long" });
    expect(addComment(made.state, { ...made.share, revokedAt: 2 }, "hello", 3, p)).toMatchObject({ ok: false, error: "not-allowed" });
  });

  it("writing to the assistant needs the chat choice in a room, and a real message", () => {
    const p = ports();
    const chat = ok(invite(emptyAccess(), input({ choice: "chat" }), 1, p)).share;
    expect(mayChat(chat, "  Hello  ")).toEqual({ ok: true, text: "Hello" });
    expect(mayChat({ ...chat, can: CHOICES["view-comment"] }, "Hello")).toMatchObject({ ok: false, error: "not-allowed" });
    expect(mayChat({ ...chat, room: false }, "Hello")).toMatchObject({ ok: false, error: "not-allowed" });
    expect(mayChat({ ...chat, revokedAt: 5 }, "Hello")).toMatchObject({ ok: false, error: "not-allowed" });
    expect(mayChat(chat, " ")).toMatchObject({ ok: false, error: "empty" });
    expect(mayChat(chat, "x".repeat(20_001))).toMatchObject({ ok: false, error: "too-long" });
  });
});

describe("coming back", () => {
  it("a fresh link signs a known person in again, and the unused link it replaces stops working", () => {
    const p = ports();
    const first = ok(invite(emptyAccess(), input(), 1_000, p));
    const again = ok(newLink(first.state, first.person.key, 2_000, p));
    expect(again.token).not.toBe(first.token);
    expect(JSON.stringify(again.state)).not.toContain(again.token);
    expect(accept(again.state, first.token, 3_000, p).ok).toBe(false);
    const signed = ok(accept(again.state, again.token, 3_000, p));
    expect(sharesOf(signed.state, signed.person.key).map((share) => share.id)).toEqual([first.share.id]);
    expect(again.invitation.expiresAt).toBe(2_000 + INVITATION_MS);
  });

  it("has no link for an unknown or a removed person", () => {
    const p = ports();
    const first = ok(invite(emptyAccess(), input(), 1_000, p));
    expect(newLink(first.state, "p_nobody", 2_000, p)).toMatchObject({ ok: false, error: "unknown-person" });
    const removed = ok(removePerson(first.state, first.person.key, 2_000));
    expect(newLink(removed.state, first.person.key, 3_000, p)).toMatchObject({ ok: false, error: "unknown-person" });
  });

  it("ending a person's sessions signs them out everywhere and keeps their shares", () => {
    const p = ports();
    const first = ok(invite(emptyAccess(), input(), 1_000, p));
    const one = ok(accept(first.state, first.token, 2_000, p));
    const link = ok(newLink(one.state, first.person.key, 3_000, p));
    const two = ok(accept(link.state, link.token, 4_000, p));
    const ended = ok(endSessions(two.state, first.person.key, 5_000));
    expect(ended.ended).toBe(2);
    expect(authenticate(ended.state, one.token, 6_000, p)).toBeNull();
    expect(authenticate(ended.state, two.token, 6_000, p)).toBeNull();
    expect(sharesOf(ended.state, first.person.key)).toHaveLength(1);
    expect(ok(endSessions(ended.state, first.person.key, 7_000)).ended).toBe(0);
    expect(endSessions(ended.state, "p_nobody", 7_000)).toMatchObject({ ok: false, error: "unknown-person" });
  });

  it("notes when a client read a share, at most once in five minutes, and an invitation renewed keeps it", () => {
    const p = ports();
    const first = ok(invite(emptyAccess(), input(), 1_000, p));
    const seen = markSeen(first.state, first.share, 10_000);
    const share = shareOf(seen, first.person.key, first.share.id)!;
    expect(share.seenAt).toBe(10_000);
    expect(markSeen(seen, share, 10_000 + SEEN_EVERY_MS - 1)).toBe(seen);
    expect(shareOf(markSeen(seen, share, 10_000 + SEEN_EVERY_MS), first.person.key, first.share.id)!.seenAt).toBe(10_000 + SEEN_EVERY_MS);
    expect(ok(invite(seen, input({ choice: "view" }), 20_000, p)).share.seenAt).toBe(10_000);
  });
});

describe("how many notes", () => {
  it("a client may leave so many an hour, and is told to come back later past that", () => {
    const p = ports();
    let state = ok(invite(emptyAccess(), input({ choice: "comment" }), 0, p));
    const share = state.share;
    let held: AccessState = state.state;
    for (let i = 0; i < COMMENTS_PER_HOUR; i++) held = ok(addComment(held, share, `note ${i}`, 1_000 + i, p)).state;
    expect(addComment(held, share, "one more", 2_000, p)).toMatchObject({ ok: false, error: "too-many" });
    expect(addComment(held, share, "an hour on", 1_000 + 60 * 60_000 + COMMENTS_PER_HOUR, p).ok).toBe(true);
    void state;
  });

  it("one client's notes never push out another's: each share keeps its own newest", () => {
    const p = ports();
    const a = ok(invite(emptyAccess(), input({ choice: "comment", email: "a@client.test", conversationId: "room-a" }), 0, p));
    const b = ok(invite(a.state, input({ choice: "comment", email: "b@client.test", conversationId: "room-b" }), 0, p));
    let held = ok(addComment(b.state, b.share, "b's only note", 1, p)).state;
    for (let i = 0; i < COMMENTS_PER_SHARE + 5; i++) held = ok(addComment(held, a.share, `a ${i}`, 10 + i * 4 * 60_000, p)).state;
    expect(commentsOf(held, b.share).map((note) => note.text)).toEqual(["b's only note"]);
    const own = commentsOf(held, a.share);
    expect(own).toHaveLength(COMMENTS_PER_SHARE);
    expect(own[0]!.text).toBe("a 5");
    expect(own.at(-1)!.text).toBe(`a ${COMMENTS_PER_SHARE + 4}`);
  });

  it("tells an address from something that is not one, before anything is opened for it", () => {
    expect(isEmail(" Ana@Client.test ")).toBe(true);
    for (const bad of ["", "ana", "ana@", "@client.test", "ana@client", "a b@client.test"]) expect(isEmail(bad), bad).toBe(false);
  });
});
