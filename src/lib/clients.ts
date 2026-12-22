// Copyright (c) 2026 the Perseva authors.
// The owner's side of clients, as the app talks to it: the shapes the server answers with and one function per act.
import { api, ApiError } from "@/state/store";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

export type ClientChoice = "view" | "comment" | "view-comment" | "chat";
export const CLIENT_CHOICES: readonly ClientChoice[] = ["view", "comment", "view-comment", "chat"];
export type ChatReason = "no-bot" | "cannot-confine" | "not-metered";

export type RoomTool = "web" | "files";

export interface ClientShare {
  id: string;
  botId: string;
  conversationId: string;
  room: boolean;
  choice?: ClientChoice;
  showToolActivity: boolean;
  /** For a room: what the bot's turns there are kept from. Absent for a share that is no room. */
  off?: RoomTool[];
  /** For a room: what the bot's AI cannot do in a client's room at all, so there is nothing to allow. */
  never?: RoomTool[];
  title: string;
  botName: string;
  notes: number;
  seenAt?: number;
}

export interface ClientPerson {
  key: string;
  email: string;
  name?: string;
  invitedAt: number;
  joinedAt?: number;
  shares: ClientShare[];
  sessions: number;
  linkWaiting: boolean;
}

export interface ClientSettings {
  anyEngine: boolean;
  roomUnitsPerDay: number;
}

export type ClientLine =
  | { id: string; at: number; from: "you" | "assistant" | "team"; text: string }
  | { id: string; at: number; from: "assistant"; activity: string }
  | { id: string; at: number; from: "assistant"; notice: "no-answer" }
  | { id: string; at: number; from: "assistant"; goal: { objective: string; status: string; done: number; total: number; items: { text: string; status: string }[] } };

export interface ClientRecordLine {
  at: number;
  what: string;
  person?: string;
  detail?: string;
}

export interface InviteInput {
  botId: string;
  email: string;
  name?: string;
  choice: ClientChoice;
  conversationId?: string;
  roomTitle?: string;
}

const send = <T>(method: string, path: string, body?: unknown) =>
  api<T>(`/api/clients${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const clientsApi = {
  people: () => api<{ people: ClientPerson[] }>("/api/clients").then((out) => out.people),
  settings: () => api<ClientSettings>("/api/clients/settings"),
  saveSettings: (change: Partial<ClientSettings>) => send<ClientSettings>("PATCH", "/settings", change),
  chatOffered: (botId: string) => api<{ offered: boolean; reason?: ChatReason }>(`/api/clients/bots/${encodeURIComponent(botId)}/chat`),
  invite: (input: InviteInput) => send<{ link: string; insecure?: true; person: ClientPerson; share: ClientShare }>("POST", "/invitations", input),
  changeShare: (id: string, change: { choice?: ClientChoice; showToolActivity?: boolean; off?: RoomTool[] }) => send<{ share: ClientShare }>("PATCH", `/shares/${id}`, change),
  revokeShare: (id: string) => send<{ ok: true }>("DELETE", `/shares/${id}`),
  notes: (id: string) => api<{ comments: { id: string; at: number; text: string }[] }>(`/api/clients/shares/${id}/comments`).then((out) => out.comments),
  preview: (id: string) => api<{ lines: ClientLine[] }>(`/api/clients/shares/${id}/preview`).then((out) => out.lines),
  newLink: (key: string) => send<{ link: string; insecure?: true }>("POST", `/people/${key}/links`),
  signOut: (key: string) => send<{ ended: number }>("DELETE", `/people/${key}/sessions`),
  remove: (key: string) => send<{ ok: true }>("DELETE", `/people/${key}`),
  record: () => api<{ events: ClientRecordLine[] }>("/api/clients/audit").then((out) => out.events),
};

const REASONS: readonly ChatReason[] = ["no-bot", "cannot-confine", "not-metered"];
export const chatReasonText = (reason: ChatReason) => t(`clients.chat.${reason}` as LocaleKey);

/** Why an act failed, in the reader's language where the server gave a reason the packs have words for. */
export function clientErrorText(cause: unknown): string {
  const reason = cause instanceof ApiError ? cause.body?.reason : undefined;
  if (typeof reason === "string" && (REASONS as readonly string[]).includes(reason)) return chatReasonText(reason as ChatReason);
  if (cause instanceof ApiError && cause.body?.code === "chat-needs-room") return t("clients.chat.roomOnly");
  if (cause instanceof ApiError && cause.body?.code === "room-taken") return t("clients.chat.roomTaken");
  return t("clients.failed", { message: cause instanceof Error ? cause.message : String(cause) });
}

const RECORD_KINDS = new Set(["invited", "signed-in", "commented", "messaged", "message-held", "share-changed", "share-revoked", "removed", "link-made", "signed-out", "settings-changed"]);
/** What happened, for the record. A kind the packs have no words for is shown as it was written. */
export const recordText = (what: string): string => (RECORD_KINDS.has(what) ? t(`clients.record.${what}` as LocaleKey) : what);

/** The conversations of a bot the owner can share as they are: its main one and its tasks. Rooms made for clients and
 * conversations opened from outside are left out; a client gets a room of their own instead. */
export function shareableConversations(bot: { threadId: string; mainThreadId?: string; tasks?: readonly { threadId: string; title: string; botApi?: boolean; outside?: boolean }[] }): { id: string; title: string | null }[] {
  const main = bot.mainThreadId ?? bot.threadId;
  const tasks = (bot.tasks ?? []).filter((task) => task.threadId !== main && !task.botApi && !task.outside).slice(0, 50);
  return [{ id: main, title: null }, ...tasks.map((task) => ({ id: task.threadId, title: task.title }))];
}
