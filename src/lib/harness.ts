// Copyright (c) 2026 the Perseva authors.
// The owner's side of the harness's settings, as the app talks to it.
import { api } from "@/state/store";

export interface HarnessSettings {
  workUnitsPerDay: number;
  backgroundUnitsPerDay: number;
  questionWaitMinutes: number;
  learning: "auto" | "propose" | "off";
  defaults: { workUnitsPerDay: number; backgroundUnitsPerDay: number; questionWaitMinutes: number };
  usedToday: { work: number; background: number };
  fixed: { goalTurns: number; goalHours: number; noProgressTurns: number; soulChangesPerDay: number; promiseReminders: number };
}

export type HarnessChange = Partial<Pick<HarnessSettings, "workUnitsPerDay" | "backgroundUnitsPerDay" | "questionWaitMinutes" | "learning">>;

/** One failure the app counted on this computer: what, where in the app, and how often. Never a conversation. */
export interface ErrorReport { id: string; place: string; name: string; message: string; stack: string[]; count: number; firstAt: number; lastAt: number; version: string; platform: string; sent: number }
/** `chose`: the owner has been told that reports are sent and has decided; until then sending is on. */
export interface ErrorReportsView { sending: boolean; chose: boolean; hasReceiver: boolean; reports: ErrorReport[] }

export const errorReportsApi = {
  read: (): Promise<ErrorReportsView> => api<ErrorReportsView>("/api/harness/errors"),
  setSending: (sending: boolean): Promise<ErrorReportsView> => api<ErrorReportsView>("/api/harness/errors", { method: "PATCH", body: JSON.stringify({ sending }) }),
  clear: (): Promise<ErrorReportsView> => api<ErrorReportsView>("/api/harness/errors", { method: "DELETE" }),
};

export const harnessApi = {
  read: async (): Promise<HarnessSettings> => (await api<{ settings: HarnessSettings }>("/api/harness/settings")).settings,
  save: async (change: HarnessChange): Promise<HarnessSettings> =>
    (await api<{ settings: HarnessSettings }>("/api/harness/settings", { method: "PATCH", body: JSON.stringify(change) })).settings,
};
