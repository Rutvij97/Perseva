// Copyright (c) 2026 the Perseva authors.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";

import {
  accept, addComment, authenticate, changeShare, choiceOf, CHOICES, commentsOf, endSessions, invite, isEmail, markSeen, mayChat, newLink, removePerson, revokeShare, shareOf, sharesOf,
  ROOM_TOOLS, type AccessPorts, type Choice, type Person, type RoomTool, type Share,
} from "../../core/access/access.ts";
import { openAccessStore } from "../../core/access/store.ts";
import { projectForClient, type ClientLine, type ClientShare, type HostLine } from "../../core/access/view.ts";
import type { ClockPort, FsPort } from "../../core/ports.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import { nodeFs, systemClock } from "./ports.ts";

export interface ClientsDeps {
  dataDir: string;
  bot(id: string): { id: string; name: string } | null | undefined;
  /** A bot's conversation: its title, and whether it is a room where turns are confined. Undefined when there is none. */
  conversation(botId: string, threadId: string): { title: string; room: boolean } | undefined;
  /** Opens a conversation of this bot's for a client, where every turn is confined. Null when it could not. */
  openRoom(botId: string, title: string): string | null;
  lines(threadId: string): HostLine[];
  busy(botId: string, threadId: string): boolean;
  /** Puts the client's message in the room and starts the bot's confined turn. `again` names a message that is in
   * the room already, left there by a turn that could not start: the turn is started for it and nothing is written. */
  send(botId: string, threadId: string, text: string, again?: string): Promise<unknown>;
  /** Whether this bot's engine can run a confined turn, how its use is billed when that is known, and whether it can
   * launch a confined turn without one of a room's tools. */
  /** `searches` false: a confined turn on this engine never has web search, whatever the owner allows. `writes` false:
   * it never writes a file. */
  engine(botId: string): { confines: boolean; billing?: "metered" | "subscription"; withholds?: boolean; searches?: boolean; writes?: boolean };
  /** The owner said a client may chat with a bot whatever its engine is billed by. */
  anyEngine(): boolean;
  /** Where the portal is reached from outside, with no path: the receiver webhooks arrive on. */
  linkBase(): string;
  /** The owner's settings for clients: whether any engine may serve them, and what one room may use in a day. */
  settings(): { anyEngine: boolean; roomUnitsPerDay: number };
  saveSettings(next: { anyEngine: boolean; roomUnitsPerDay: number }): void;
  /** Tells the owner that a client wrote or left a note. The words are the caller's, in the owner's language. */
  tell?(event: ClientNews): void;
  /** The usage governor's word on one more turn in this room. */
  admit(botId: string, threadId: string): { ok: true; release(): void } | { ok: false; detail: string };
  fs?: FsPort;
  clock?: ClockPort;
}

export interface ClientNews {
  kind: "message" | "note";
  botId: string;
  threadId: string;
  /** The client's name, or their address when they gave none. */
  who: string;
  title: string;
  text: string;
}

/** A client who writes many messages in a row is announced once, not once a message. */
export const TELL_MESSAGE_EVERY_MS = 10 * 60_000;

export interface Answer {
  status: number;
  body: unknown;
}

/** Every refusal a client gets carries a code. The client's page words it in the client's own language from the code;
 * the English beside it is for someone reading the answer by hand. */
const NOT_FOUND: Answer = { status: 404, body: { error: "Not found.", code: "not-found" } };
const SIGN_IN: Answer = { status: 401, body: { error: "Sign in with your invitation link.", code: "sign-in" } };
export const PORTAL_PATH = "/hooks/portal";
/** The newest lines of a conversation one read returns. A page that is open reads every few seconds, so a read is bounded
 * whatever the conversation's length. */
export const LINES_SENT = 200;
/** Whether the one asking may see a bot, or one conversation of it. On a team install an admin does not see everything. */
export type Sees = (botId: string, conversationId?: string) => boolean;
const SEES_ALL: Sees = () => true;
const answer = (status: number, body: unknown): Answer => ({ status, body });
const text = (value: unknown): string => (typeof value === "string" ? value : "");
/** What a room on this engine never has, whatever the owner allows. */
const never = (engine: { searches?: boolean; writes?: boolean }): { never?: RoomTool[] } => {
  const tools: RoomTool[] = [...(engine.searches === false ? ["web" as const] : []), ...(engine.writes === false ? ["files" as const] : [])];
  return tools.length ? { never: tools } : {};
};
const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** People from outside the team: the owner's side (invite, change, revoke, remove, read notes, preview) and the client's own
 * side, which is the only thing a client can reach. Rules live in core/access; this keeps the file and talks to the server. */
export function createClients(deps: ClientsDeps) {
  const fs = deps.fs ?? nodeFs;
  const clock = deps.clock ?? systemClock;
  const store = openAccessStore({ fs, clock, path: join(deps.dataDir, "core", "clients.json"), auditPath: join(deps.dataDir, "core", "clients-audit.ndjson") });
  const toldAt = new Map<string, number>();
  const tell = (kind: ClientNews["kind"], share: Share, person: Person, words: string) => {
    if (!deps.tell) return;
    if (kind === "message") {
      const last = toldAt.get(share.id);
      if (last !== undefined && clock.now() - last < TELL_MESSAGE_EVERY_MS) return;
      toldAt.set(share.id, clock.now());
    }
    try {
      deps.tell({ kind, botId: share.botId, threadId: share.conversationId, who: person.name || person.email, title: deps.conversation(share.botId, share.conversationId)?.title ?? "", text: redactSecretsInText(words).slice(0, 200) });
    } catch {
      // Telling the owner is a courtesy: failing at it must not fail what the client did.
    }
  };
  const ports: AccessPorts = {
    hash: (value) => createHash("sha256").update(value, "utf8").digest("hex"),
    newId: () => randomUUID(),
    newToken: () => randomBytes(32).toString("base64url"),
  };

  /** Why a client cannot chat with this bot: a reason the app words for the owner, and the English beside it for someone
   * reading the answer by hand. Null when they can. */
  function chatRefusal(botId: string): { reason: "no-bot" | "cannot-confine" | "not-metered"; error: string } | null {
    const bot = deps.bot(botId);
    if (!bot) return { reason: "no-bot", error: "There is no such bot." };
    const engine = deps.engine(botId);
    if (!engine.confines) return { reason: "cannot-confine", error: "This bot's AI cannot run a confined turn, so a client cannot write to it." };
    if (engine.billing !== "metered" && !deps.anyEngine()) {
      return { reason: "not-metered", error: "A client's turns run only on pay-per-use AI, not on a personal subscription. Give this bot an API-key engine, or allow any engine for clients in config (core.clientEngines)." };
    }
    return null;
  }

  const shareForOwner = (share: Share) => ({
    id: share.id, botId: share.botId, conversationId: share.conversationId, room: share.room, choice: choiceOf(share.can), showToolActivity: share.showToolActivity,
    ...(share.room ? { off: share.off ?? [], ...never(deps.engine(share.botId)) } : {}),
    title: deps.conversation(share.botId, share.conversationId)?.title ?? "", botName: deps.bot(share.botId)?.name ?? "",
    notes: commentsOf(store.state(), share).length, ...(share.seenAt !== undefined ? { seenAt: share.seenAt } : {}),
  });
  /** The link is the outside address of the portal with the token after the #, which a browser never sends to a server. */
  const linkOf = (token: string) => `${deps.linkBase().replace(/\/+$/, "")}${PORTAL_PATH}#t=${token}`;
  /** A link on plain http to anything but this computer: the token, and then the session, would cross the network unencrypted. */
  const linkWarning = (): { insecure: true } | Record<string, never> => {
    try {
      const base = new URL(deps.linkBase());
      return base.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) ? { insecure: true } : {};
    } catch {
      return {};
    }
  };
  const personForOwner = (person: Person, sees: Sees = SEES_ALL) => ({
    key: person.key, email: person.email, ...(person.name ? { name: person.name } : {}), invitedAt: person.invitedAt, ...(person.joinedAt ? { joinedAt: person.joinedAt } : {}),
    shares: sharesOf(store.state(), person.key).filter((share) => sees(share.botId, share.conversationId)).map(shareForOwner),
    sessions: store.state().sessions.filter((session) => session.person === person.key && session.revokedAt === undefined && session.expiresAt > clock.now()).length,
    linkWaiting: store.state().invitations.some((one) => one.person === person.key && one.usedAt === undefined && one.expiresAt > clock.now()),
  });
  // Redacted here as well as where the rows are read: nothing that looks like a secret leaves by this door, whoever fed it.
  const linesFor = (share: Share): { lines: ClientLine[]; earlier: boolean } => {
    const all = projectForClient(deps.lines(share.conversationId), share);
    const lines = all.slice(-LINES_SENT).map((line) => ("text" in line ? { ...line, text: redactSecretsInText(line.text) } : line));
    return { lines, earlier: all.length > lines.length };
  };
  /** What a client is sent for one read, with a short mark of it: a page that already holds the same is told only that. */
  const viewOf = (share: Share) => {
    const { lines, earlier } = linesFor(share);
    const can = { ...share.can };
    const mark = createHash("sha256").update(JSON.stringify([lines, can, earlier]), "utf8").digest("base64url").slice(0, 22);
    return { lines, can, mark, ...(earlier ? { earlier: true as const } : {}) };
  };
  const shareForClient = (share: Share): ClientShare => ({
    id: share.id, title: deps.conversation(share.botId, share.conversationId)?.title || "Conversation", assistant: deps.bot(share.botId)?.name ?? "Assistant", can: { ...share.can },
  });

  /** The owner's side. The caller has already been checked to be the owner or an admin. */
  /** `sees`: what the one asking may see of the install. A share of a conversation hidden from them is, to them, not there. */
  async function owner(method: string, path: string, body: unknown, sees: Sees = SEES_ALL): Promise<Answer | null> {
    const input = record(body);
    const shown = (id: string) => store.state().shares.find((share) => share.id === id && share.revokedAt === undefined && sees(share.botId, share.conversationId));
    if (path === "" && method === "GET") {
      return answer(200, { people: store.state().people.filter((person) => person.removedAt === undefined).map((person) => personForOwner(person, sees)) });
    }
    if (path === "/invitations" && method === "POST") {
      const botId = text(input.botId);
      const bot = deps.bot(botId);
      if (!bot || !sees(botId)) return answer(404, { error: "There is no such bot." });
      const choice = text(input.choice) as Choice;
      if (!CHOICES[choice]) return answer(400, { error: "choice is view, comment, view-comment or chat." });
      // Checked before a room is opened for it: a mistyped address must not leave an empty room behind.
      if (!isEmail(text(input.email))) return answer(400, { error: "That is not an email address.", code: "bad-email" });
      if (choice === "chat") {
        const refusal = chatRefusal(botId);
        if (refusal) return answer(409, { error: refusal.error, code: "chat_unavailable", reason: refusal.reason });
      }
      let conversationId = text(input.conversationId);
      let room = false;
      let opened = false;
      if (conversationId) {
        const conversation = deps.conversation(botId, conversationId);
        if (!conversation || !sees(botId, conversationId)) return answer(404, { error: "There is no such conversation of that bot." });
        room = conversation.room;
        // One room, one client: in a room two people shared, each would read the other's messages as their own. A share
        // that has ended still holds the room, since what that client wrote stays in it.
        const holder = room ? store.state().shares.find((share) => share.conversationId === conversationId) : undefined;
        const invited = store.state().people.find((person) => person.email === text(input.email).trim().toLowerCase());
        if (holder && holder.person !== invited?.key) return answer(409, { error: "This room was made for another client. Open a new room for this one.", code: "room-taken" });
      } else {
        const title = text(input.roomTitle).trim() || `Room for ${text(input.name).trim() || text(input.email).trim()}`;
        const made = deps.openRoom(botId, title);
        if (!made) return answer(409, { error: "A room could not be opened for this bot." });
        conversationId = made;
        room = true;
        opened = true;
      }
      const made = invite(store.state(), { email: text(input.email), ...(text(input.name) ? { name: text(input.name) } : {}), botId, conversationId, room, choice, showToolActivity: input.showToolActivity === true }, clock.now(), ports);
      if (!made.ok) return answer(made.error === "chat-needs-room" ? 409 : 400, { error: made.message, code: made.error });
      store.save(made.state);
      store.audit({ what: "invited", person: made.person.key, share: made.share.id, detail: `${choice}${opened ? ", new room" : ""}` });
      // The token is in this one answer and nowhere else: only its hash is kept.
      return answer(201, { person: personForOwner(made.person), share: shareForOwner(made.share), token: made.token, link: linkOf(made.token), ...linkWarning(), expiresAt: made.invitation.expiresAt });
    }
    let m = /^\/shares\/([\w-]+)$/.exec(path);
    if (m && method === "PATCH") {
      const choice = input.choice === undefined ? undefined : (text(input.choice) as Choice);
      const current = shown(m[1]!);
      if (!current) return answer(404, { error: "There is no such share.", code: "unknown-share" });
      if (choice === "chat") {
        const refusal = chatRefusal(current.botId);
        if (refusal) return answer(409, { error: refusal.error, code: "chat_unavailable", reason: refusal.reason });
      }
      if (input.off !== undefined && !(Array.isArray(input.off) && input.off.every((tool) => typeof tool === "string"))) return answer(400, { error: "off is a list of web and files.", code: "bad-tool" });
      const off = input.off as RoomTool[] | undefined;
      if (off?.length && !deps.engine(current.botId).withholds) return answer(409, { error: "This bot's AI cannot be kept from a room's tools. Give the bot an engine that can, or leave them on.", code: "cannot-withhold" });
      const changed = changeShare(store.state(), m[1]!, { ...(choice !== undefined ? { choice } : {}), ...(typeof input.showToolActivity === "boolean" ? { showToolActivity: input.showToolActivity } : {}), ...(off ? { off } : {}) }, clock.now());
      if (!changed.ok) return answer(changed.error === "unknown-share" ? 404 : changed.error === "chat-needs-room" || changed.error === "not-a-room" ? 409 : 400, { error: changed.message, code: changed.error });
      store.save(changed.state);
      store.audit({ what: "share-changed", person: changed.share.person, share: changed.share.id, detail: [choiceOf(changed.share.can) ?? "", ...(off ? [`without: ${changed.share.off?.join(", ") || "nothing"}`] : [])].filter(Boolean).join("; ") });
      return answer(200, { share: shareForOwner(changed.share) });
    }
    if (m && method === "DELETE") {
      if (!shown(m[1]!)) return answer(404, { error: "There is no such share." });
      const revoked = revokeShare(store.state(), m[1]!, clock.now());
      if (!revoked.ok) return answer(404, { error: revoked.message });
      store.save(revoked.state);
      store.audit({ what: "share-revoked", person: revoked.share.person, share: revoked.share.id });
      return answer(200, { ok: true });
    }
    m = /^\/shares\/([\w-]+)\/(comments|preview)$/.exec(path);
    if (m && method === "GET") {
      const share = shown(m[1]!);
      if (!share) return answer(404, { error: "There is no such share." });
      if (m[2] === "comments") return answer(200, { comments: commentsOf(store.state(), share).map((comment) => ({ id: comment.id, at: comment.at, text: comment.text })) });
      // Exactly what the client is sent, made by the same function.
      return answer(200, { share: shareForClient(share), lines: viewOf(share).lines });
    }
    if (path === "/settings" && method === "GET") return answer(200, deps.settings());
    if (path === "/settings" && method === "PATCH") {
      const now = deps.settings();
      const units = input.roomUnitsPerDay;
      if (input.anyEngine !== undefined && typeof input.anyEngine !== "boolean") return answer(400, { error: "anyEngine is true or false." });
      if (units !== undefined && (typeof units !== "number" || !Number.isInteger(units) || units < 0 || units > 1e12)) return answer(400, { error: "roomUnitsPerDay is a whole number, zero or more." });
      const next = { anyEngine: typeof input.anyEngine === "boolean" ? input.anyEngine : now.anyEngine, roomUnitsPerDay: typeof units === "number" ? units : now.roomUnitsPerDay };
      deps.saveSettings(next);
      store.audit({ what: "settings-changed", detail: `${next.anyEngine ? "any engine" : "pay-per-use only"}, ${next.roomUnitsPerDay} a day per room` });
      return answer(200, deps.settings());
    }
    m = /^\/bots\/([\w-]+)\/chat$/.exec(path);
    if (m && method === "GET") {
      const refusal = sees(m[1]!) ? chatRefusal(m[1]!) : { reason: "no-bot" as const };
      return answer(200, refusal ? { offered: false, reason: refusal.reason } : { offered: true });
    }
    if (path === "/audit" && method === "GET") {
      const people = new Map(store.state().people.map((person) => [person.key, person.email]));
      return answer(200, { events: store.audited(200).map((line) => ({ at: line.at, what: line.what, ...(line.person ? { person: people.get(line.person) ?? "" } : {}), ...(line.share ? { share: line.share } : {}), ...(line.detail ? { detail: line.detail } : {}) })) });
    }
    m = /^\/people\/([\w-]+)\/(links|sessions)$/.exec(path);
    if (m && m[2] === "links" && method === "POST") {
      const made = newLink(store.state(), m[1]!, clock.now(), ports);
      if (!made.ok) return answer(404, { error: made.message });
      store.save(made.state);
      store.audit({ what: "link-made", person: made.person.key });
      return answer(201, { token: made.token, link: linkOf(made.token), ...linkWarning(), expiresAt: made.invitation.expiresAt });
    }
    if (m && m[2] === "sessions" && method === "DELETE") {
      const ended = endSessions(store.state(), m[1]!, clock.now());
      if (!ended.ok) return answer(404, { error: ended.message });
      store.save(ended.state);
      store.audit({ what: "signed-out", person: ended.person.key, detail: String(ended.ended) });
      return answer(200, { ended: ended.ended });
    }
    m = /^\/people\/([\w-]+)$/.exec(path);
    if (m && method === "DELETE") {
      const removed = removePerson(store.state(), m[1]!, clock.now());
      if (!removed.ok) return answer(404, { error: removed.message });
      store.save(removed.state);
      store.audit({ what: "removed", person: removed.person.key });
      return answer(200, { ok: true });
    }
    return null;
  }

  /** The client's side: all a client can reach. Anything not theirs answers 404, the same as something that does not exist. */
  async function portal(method: string, path: string, token: string, body: unknown, read: { since?: string } = {}): Promise<Answer | null> {
    const input = record(body);
    if (path === "/accept" && method === "POST") {
      const signed = accept(store.state(), text(input.token), clock.now(), ports);
      if (!signed.ok) return answer(401, { error: signed.message, code: "link-invalid" });
      store.save(signed.state);
      store.audit({ what: "signed-in", person: signed.person.key });
      return answer(200, { session: signed.token, email: signed.person.email, ...(signed.person.name ? { name: signed.person.name } : {}) });
    }
    const who = authenticate(store.state(), token, clock.now(), ports);
    if (!who) return SIGN_IN;
    if (who.state !== store.state()) store.save(who.state);
    const person = who.person;
    if (path === "/me" && method === "GET") return answer(200, { email: person.email, ...(person.name ? { name: person.name } : {}) });
    if (path === "/sign-out" && method === "POST") {
      store.save({ ...store.state(), sessions: store.state().sessions.map((session) => (session.id === who.session.id ? { ...session, revokedAt: clock.now() } : session)) });
      return answer(200, { ok: true });
    }
    if (path === "/shares" && method === "GET") return answer(200, { shares: sharesOf(store.state(), person.key).map(shareForClient) });
    const m = /^\/shares\/([\w-]+)\/(messages|comments)$/.exec(path);
    if (!m) return null;
    const share = shareOf(store.state(), person.key, m[1]!);
    if (!share) return NOT_FOUND;
    if (m[2] === "comments") {
      if (!share.can.comment) return NOT_FOUND;
      if (method === "GET") return answer(200, { comments: commentsOf(store.state(), share).map((comment) => ({ id: comment.id, at: comment.at, text: comment.text })) });
      if (method !== "POST") return null;
      const noted = addComment(store.state(), share, text(input.text), clock.now(), ports);
      if (!noted.ok) return answer(noted.error === "too-many" ? 429 : 400, { error: noted.message, code: noted.error });
      store.save(noted.state);
      store.audit({ what: "commented", person: person.key, share: share.id });
      tell("note", share, person, noted.comment.text);
      return answer(201, { comment: { id: noted.comment.id, at: noted.comment.at, text: noted.comment.text } });
    }
    if (method === "GET") {
      if (!share.can.view) return NOT_FOUND;
      const seen = markSeen(store.state(), share, clock.now());
      if (seen !== store.state()) store.save(seen);
      const view = viewOf(share);
      const working = deps.busy(share.botId, share.conversationId);
      if (read.since && read.since === view.mark) return answer(200, { same: true, working, can: view.can, mark: view.mark });
      return answer(200, { ...view, working });
    }
    if (method !== "POST") return null;
    if (!share.can.chat) return NOT_FOUND;
    const allowed = mayChat(share, text(input.text));
    if (!allowed.ok) return answer(400, { error: allowed.message, code: allowed.error });
    // The bot's engine may have been changed since the owner switched a tool off: a turn that cannot be kept from it is not started.
    if (chatRefusal(share.botId) || (roomOff(share.conversationId).length > 0 && !deps.engine(share.botId).withholds)) return answer(409, { error: "The assistant cannot take messages here right now.", code: "unavailable" });
    if (deps.busy(share.botId, share.conversationId)) return answer(409, { error: "The assistant is still answering. Try again in a moment.", code: "busy" });
    const admitted = deps.admit(share.botId, share.conversationId);
    if (!admitted.ok) {
      store.audit({ what: "message-held", person: person.key, share: share.id, detail: admitted.detail });
      return answer(429, { error: "The assistant is paused for today. Your message was not sent.", code: "paused" });
    }
    // A turn that could not start, or ended with nothing said, leaves its message as the last words in the room:
    // trying again must not write it twice.
    const last = deps.lines(share.conversationId).findLast((line) => line.kind === "text");
    const stranded = last && last.role === "user" && last.text === allowed.text ? last.id : undefined;
    try {
      await deps.send(share.botId, share.conversationId, allowed.text, stranded);
    } catch {
      admitted.release();
      return answer(409, { error: "The assistant could not take your message. Try again in a moment.", code: "try-again" });
    }
    store.audit({ what: "messaged", person: person.key, share: share.id });
    tell("message", share, person, allowed.text);
    return answer(202, { ok: true });
  }

  /** Whether a conversation is a room a client was ever given: its turns are a client's, and are prompted as such. A
   * revoked share still counts, so taking a room back never turns its history into an ordinary conversation's. */
  const holdsRoom = (threadId: string): boolean => store.state().shares.some((share) => share.room && share.conversationId === threadId);
  /** What a turn in this room is kept from. Every share of the room counts, a revoked one too: taking a share back never
   * gives a room its tools back. */
  const roomOff = (threadId: string): RoomTool[] => {
    const off = new Set(store.state().shares.filter((share) => share.room && share.conversationId === threadId).flatMap((share) => share.off ?? []));
    return ROOM_TOOLS.filter((tool) => off.has(tool));
  };

  return { owner, portal, chatRefusal, holdsRoom, roomOff, state: () => store.state() };
}

export type Clients = ReturnType<typeof createClients>;
