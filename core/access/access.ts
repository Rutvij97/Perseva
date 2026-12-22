// Copyright (c) 2026 the Perseva authors.

/** People from outside the team, what each has been shown, and what each may do with it. Written new for this product:
 * a client is not a teammate, holds no session of the app's own, and reaches nothing but what a share names. */

export interface Can {
  /** Reads the shared conversation. */
  view: boolean;
  /** Leaves notes for the team; a comment never starts a bot's turn. */
  comment: boolean;
  /** Writes to the bot there. Always includes view; every such turn is confined. */
  chat: boolean;
}

/** The four choices the owner is offered. */
export type Choice = "view" | "comment" | "view-comment" | "chat";
export const CHOICES: Readonly<Record<Choice, Can>> = {
  view: { view: true, comment: false, chat: false },
  comment: { view: false, comment: true, chat: false },
  "view-comment": { view: true, comment: true, chat: false },
  chat: { view: true, comment: false, chat: true },
};
export const choiceOf = (can: Can): Choice | undefined => (Object.keys(CHOICES) as Choice[]).find((choice) => CHOICES[choice].view === can.view && CHOICES[choice].comment === can.comment && CHOICES[choice].chat === can.chat);

export interface Person {
  /** A hash of the email, so a share survives a new device and the address is not a key in every record. */
  key: string;
  email: string;
  name?: string;
  invitedAt: number;
  joinedAt?: number;
  removedAt?: number;
}

export interface Invitation {
  id: string;
  person: string;
  /** Only the hash is kept: the link is shown once. */
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
}

/** What a turn in a client's room can be kept from: searching the web, and writing files in the room's folder. */
export type RoomTool = "web" | "files";
export const ROOM_TOOLS: readonly RoomTool[] = ["web", "files"];

export interface Share {
  id: string;
  person: string;
  botId: string;
  conversationId: string;
  /** A conversation made for this client, where turns are confined. Chat is offered nowhere else. */
  room: boolean;
  can: Can;
  /** Tool activity is off unless the owner turns it on. Costs are never shown to a client. */
  showToolActivity: boolean;
  createdAt: number;
  changedAt: number;
  revokedAt?: number;
  /** When its client last read it, so the team does not forget who is reading. */
  seenAt?: number;
  /** What a turn in this room is kept from, by the owner's choice. Absent, nothing. */
  off?: RoomTool[];
}

export interface ClientSession {
  id: string;
  person: string;
  tokenHash: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  revokedAt?: number;
}

export interface Comment {
  id: string;
  shareId: string;
  person: string;
  text: string;
  at: number;
}

export interface AccessState {
  people: Person[];
  invitations: Invitation[];
  shares: Share[];
  sessions: ClientSession[];
  comments: Comment[];
}

export const emptyAccess = (): AccessState => ({ people: [], invitations: [], shares: [], sessions: [], comments: [] });

export const INVITATION_MS = 7 * 24 * 60 * 60_000;
export const SESSION_MS = 30 * 24 * 60 * 60_000;
export const COMMENT_MAX_CHARS = 4_000;
export const MESSAGE_MAX_CHARS = 20_000;
/** Notes kept per share; the oldest of that share leave first, and one client's notes never push out another's. */
export const COMMENTS_PER_SHARE = 200;
export const COMMENTS_PER_HOUR = 20;

/** What the store cannot do itself: hash a secret, and make an id or a token nobody can guess. */
export interface AccessPorts {
  hash(text: string): string;
  newId(): string;
  newToken(): string;
}

export type AccessError = "bad-email" | "bad-choice" | "chat-needs-room" | "not-a-room" | "bad-tool" | "unknown-person" | "unknown-share" | "not-allowed" | "empty" | "too-long" | "too-many";
export type Result<T> = ({ ok: true; state: AccessState } & T) | { ok: false; error: AccessError; message: string };
const fail = (error: AccessError, message: string): { ok: false; error: AccessError; message: string } => ({ ok: false, error, message });

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
export const isEmail = (text: string): boolean => EMAIL.test(text.trim().toLowerCase());
export const personKey = (email: string, ports: Pick<AccessPorts, "hash">): string => `p_${ports.hash(email.trim().toLowerCase()).slice(0, 24)}`;

export interface InviteInput {
  email: string;
  name?: string;
  botId: string;
  conversationId: string;
  room: boolean;
  choice: Choice;
  showToolActivity?: boolean;
}

/** Invites a person and shares one conversation with them. The token is returned once and only its hash is kept. Inviting
 * someone already known adds the share and mints a fresh link; a removed person is known again. */
export function invite(state: AccessState, input: InviteInput, now: number, ports: AccessPorts): Result<{ person: Person; share: Share; invitation: Invitation; token: string }> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) return fail("bad-email", "That is not an email address.");
  const can = CHOICES[input.choice];
  if (!can) return fail("bad-choice", "Choose view, comment, view and comment, or chat.");
  if (can.chat && !input.room) return fail("chat-needs-room", "Chat is offered only in a room made for the client, where the bot's turns are confined.");
  const key = personKey(email, ports);
  const known = state.people.find((person) => person.key === key);
  const { removedAt: _removed, ...kept } = known ?? { key, email, invitedAt: now };
  const person: Person = { ...kept, ...(input.name?.trim() ? { name: input.name.trim().slice(0, 80) } : {}) };
  const same = state.shares.find((share) => share.person === key && share.conversationId === input.conversationId && share.revokedAt === undefined);
  const share: Share = {
    id: same?.id ?? ports.newId(), person: key, botId: input.botId, conversationId: input.conversationId, room: input.room,
    can: { ...can }, showToolActivity: input.showToolActivity === true, createdAt: same?.createdAt ?? now, changedAt: now,
    ...(same?.seenAt !== undefined ? { seenAt: same.seenAt } : {}),
    ...(input.room && same?.room && same.off?.length ? { off: [...same.off] } : {}),
  };
  const token = ports.newToken();
  const invitation: Invitation = { id: ports.newId(), person: key, tokenHash: ports.hash(token), createdAt: now, expiresAt: now + INVITATION_MS };
  return {
    ok: true, person, share, invitation, token,
    state: {
      ...state,
      people: [...state.people.filter((one) => one.key !== key), person],
      shares: [...state.shares.filter((one) => one.id !== share.id), share],
      invitations: [...state.invitations.filter((one) => one.person !== key || one.usedAt !== undefined), invitation],
    },
  };
}

/** Opens a single-use invitation link and signs the person in. A used, expired or unknown link answers the same way. */
export function accept(state: AccessState, token: string, now: number, ports: AccessPorts): Result<{ person: Person; session: ClientSession; token: string }> {
  const hash = ports.hash(token);
  const invitation = state.invitations.find((one) => one.tokenHash === hash);
  const person = invitation && state.people.find((one) => one.key === invitation.person && one.removedAt === undefined);
  if (!invitation || !person || invitation.usedAt !== undefined || invitation.expiresAt <= now) return fail("not-allowed", "This link is not valid any more. Ask for a new one.");
  const sessionToken = ports.newToken();
  const session: ClientSession = { id: ports.newId(), person: person.key, tokenHash: ports.hash(sessionToken), createdAt: now, lastSeenAt: now, expiresAt: now + SESSION_MS };
  const joined: Person = { ...person, joinedAt: person.joinedAt ?? now };
  return {
    ok: true, person: joined, session, token: sessionToken,
    state: {
      ...state,
      people: state.people.map((one) => (one.key === joined.key ? joined : one)),
      invitations: state.invitations.map((one) => (one.id === invitation.id ? { ...one, usedAt: now } : one)),
      sessions: [...state.sessions.filter((one) => one.revokedAt === undefined && one.expiresAt > now), session],
    },
  };
}

/** Who a session token belongs to, if it is still good. The session's life slides while it is used. */
export function authenticate(state: AccessState, token: string, now: number, ports: Pick<AccessPorts, "hash">): { person: Person; session: ClientSession; state: AccessState } | null {
  if (!token) return null;
  const hash = ports.hash(token);
  const session = state.sessions.find((one) => one.tokenHash === hash);
  if (!session || session.revokedAt !== undefined || session.expiresAt <= now) return null;
  const person = state.people.find((one) => one.key === session.person && one.removedAt === undefined);
  if (!person) return null;
  // Written at most once an hour, so reading does not rewrite the file on every request.
  if (now - session.lastSeenAt < 60 * 60_000) return { person, session, state };
  const seen: ClientSession = { ...session, lastSeenAt: now, expiresAt: now + SESSION_MS };
  return { person, session: seen, state: { ...state, sessions: state.sessions.map((one) => (one.id === seen.id ? seen : one)) } };
}

/** The shares a person holds now. Nothing else exists for them. */
export const sharesOf = (state: AccessState, person: string): Share[] => state.shares.filter((share) => share.person === person && share.revokedAt === undefined);
/** One share of a person's, or nothing: a share that is not theirs is indistinguishable from one that does not exist. */
export const shareOf = (state: AccessState, person: string, shareId: string): Share | undefined => sharesOf(state, person).find((share) => share.id === shareId);

export function changeShare(state: AccessState, shareId: string, change: { choice?: Choice; showToolActivity?: boolean; off?: readonly RoomTool[] }, now: number): Result<{ share: Share }> {
  const share = state.shares.find((one) => one.id === shareId && one.revokedAt === undefined);
  if (!share) return fail("unknown-share", "There is no such share.");
  const can = change.choice === undefined ? share.can : CHOICES[change.choice];
  if (!can) return fail("bad-choice", "Choose view, comment, view and comment, or chat.");
  if (can.chat && !share.room) return fail("chat-needs-room", "Chat is offered only in a room made for the client, where the bot's turns are confined.");
  if (change.off !== undefined && !share.room) return fail("not-a-room", "Only a room made for a client has tools to switch off.");
  if (change.off !== undefined && !change.off.every((tool) => ROOM_TOOLS.includes(tool))) return fail("bad-tool", "A room's tools are web and files.");
  const { off: _was, ...rest } = share;
  const off = change.off === undefined ? share.off ?? [] : ROOM_TOOLS.filter((tool) => change.off!.includes(tool));
  const next: Share = { ...rest, can: { ...can }, showToolActivity: change.showToolActivity ?? share.showToolActivity, changedAt: now, ...(off.length ? { off } : {}) };
  return { ok: true, share: next, state: { ...state, shares: state.shares.map((one) => (one.id === next.id ? next : one)) } };
}

export function revokeShare(state: AccessState, shareId: string, now: number): Result<{ share: Share }> {
  const share = state.shares.find((one) => one.id === shareId && one.revokedAt === undefined);
  if (!share) return fail("unknown-share", "There is no such share.");
  const next: Share = { ...share, revokedAt: now };
  return { ok: true, share: next, state: { ...state, shares: state.shares.map((one) => (one.id === next.id ? next : one)) } };
}

/** Removes a person: their sessions end at once, their links stop working, and their shares are revoked. */
export function removePerson(state: AccessState, key: string, now: number): Result<{ person: Person }> {
  const person = state.people.find((one) => one.key === key && one.removedAt === undefined);
  if (!person) return fail("unknown-person", "There is no such person.");
  const removed: Person = { ...person, removedAt: now };
  return {
    ok: true, person: removed,
    state: {
      ...state,
      people: state.people.map((one) => (one.key === key ? removed : one)),
      sessions: state.sessions.map((one) => (one.person === key && one.revokedAt === undefined ? { ...one, revokedAt: now } : one)),
      invitations: state.invitations.filter((one) => one.person !== key),
      shares: state.shares.map((one) => (one.person === key && one.revokedAt === undefined ? { ...one, revokedAt: now } : one)),
    },
  };
}

/** A fresh single-use link for someone already invited, whose first link was used or ran out. Any link of theirs not yet
 * used stops working, so one person never has two good links. */
export function newLink(state: AccessState, key: string, now: number, ports: AccessPorts): Result<{ person: Person; invitation: Invitation; token: string }> {
  const person = state.people.find((one) => one.key === key && one.removedAt === undefined);
  if (!person) return fail("unknown-person", "There is no such person.");
  const token = ports.newToken();
  const invitation: Invitation = { id: ports.newId(), person: key, tokenHash: ports.hash(token), createdAt: now, expiresAt: now + INVITATION_MS };
  return { ok: true, person, invitation, token, state: { ...state, invitations: [...state.invitations.filter((one) => one.person !== key || one.usedAt !== undefined), invitation] } };
}

/** Signs a person out everywhere. They stay invited and keep their shares; they need a new link to come back. */
export function endSessions(state: AccessState, key: string, now: number): Result<{ person: Person; ended: number }> {
  const person = state.people.find((one) => one.key === key && one.removedAt === undefined);
  if (!person) return fail("unknown-person", "There is no such person.");
  const live = (one: ClientSession) => one.person === key && one.revokedAt === undefined && one.expiresAt > now;
  return { ok: true, person, ended: state.sessions.filter(live).length, state: { ...state, sessions: state.sessions.map((one) => (live(one) ? { ...one, revokedAt: now } : one)) } };
}

export const SEEN_EVERY_MS = 5 * 60_000;
/** Notes that the client read a share. The same state comes back when it was noted in the last five minutes, so reading
 * does not rewrite the file on every request. */
export function markSeen(state: AccessState, share: Share, now: number): AccessState {
  if (share.seenAt !== undefined && now - share.seenAt < SEEN_EVERY_MS) return state;
  return { ...state, shares: state.shares.map((one) => (one.id === share.id ? { ...one, seenAt: now } : one)) };
}

/** A note from the client for the team. It is kept beside the share and never becomes a message to a bot. */
export function addComment(state: AccessState, share: Share, text: string, now: number, ports: Pick<AccessPorts, "newId">): Result<{ comment: Comment }> {
  if (!share.can.comment || share.revokedAt !== undefined) return fail("not-allowed", "You cannot leave a note here.");
  const clean = text.trim();
  if (!clean) return fail("empty", "Write something first.");
  if (clean.length > COMMENT_MAX_CHARS) return fail("too-long", `A note is at most ${COMMENT_MAX_CHARS} characters.`);
  const own = state.comments.filter((one) => one.shareId === share.id);
  if (own.filter((one) => now - one.at < 60 * 60_000).length >= COMMENTS_PER_HOUR) return fail("too-many", "That is a lot of notes in an hour. Try again later.");
  const comment: Comment = { id: ports.newId(), shareId: share.id, person: share.person, text: clean, at: now };
  const leaving = new Set(own.slice(0, Math.max(0, own.length + 1 - COMMENTS_PER_SHARE)).map((one) => one.id));
  return { ok: true, comment, state: { ...state, comments: [...state.comments.filter((one) => !leaving.has(one.id)), comment] } };
}

/** The client's own notes on a share. They never see anyone else's. */
export const commentsOf = (state: AccessState, share: Share): Comment[] => state.comments.filter((comment) => comment.shareId === share.id && comment.person === share.person);

/** Whether the client may write to the bot here, with the reason when not, in words for the client. */
export function mayChat(share: Share, text: string): { ok: true; text: string } | { ok: false; error: AccessError; message: string } {
  if (!share.can.chat || !share.room || share.revokedAt !== undefined) return fail("not-allowed", "You cannot write to the assistant here.");
  const clean = text.trim();
  if (!clean) return fail("empty", "Write something first.");
  if (clean.length > MESSAGE_MAX_CHARS) return fail("too-long", `A message is at most ${MESSAGE_MAX_CHARS} characters.`);
  return { ok: true, text: clean };
}
