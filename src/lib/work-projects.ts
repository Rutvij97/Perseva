// Projects, as the page keeps them: read from the server while something shows them (the sidebar's row, the
// projects page) and again whenever the server says they changed. Only an admin's session can read them; for anyone
// else the list stays empty.
import { useSyncExternalStore } from "react";

import { api } from "@/state/api";
import { listenLiveFrames } from "./live-events";

export interface WorkProjectFile { name: string; bytes: number; modifiedAt: number }
export interface WorkProject {
  id: string;
  name: string;
  emoji?: string;
  description: string;
  instructions: string;
  botIds: string[];
  /** What each member is here for, by bot id. */
  notes: Record<string, string>;
  model?: { instanceId: string; model: string };
  threads: Array<{ threadId: string; botId: string; startedAt?: number }>;
  files: WorkProjectFile[];
  /** The project's Huddle: the group chat where all its bots talk together. */
  huddleGroupId?: string;
}

/** `focus`: the project the projects page shows; none shows the list of them. */
/** `refused`: the server said this session may not read projects (not an admin's), which is not a failure to retry. */
/** `naming`: the page was opened to name a new project, so its list shows the field for one. */
export interface Shown { focus: string | null; naming: boolean; projects: WorkProject[]; loaded: boolean; error: string | null; refused: boolean }
let shown: Shown = { focus: null, naming: false, projects: [], loaded: false, error: null, refused: false };
let retry: ReturnType<typeof setTimeout> | undefined;
const RETRY_MS = 15_000;
const watchers = new Set<() => void>();
const set = (next: Partial<Shown>) => { shown = { ...shown, ...next }; for (const watcher of watchers) watcher(); };
let stopListening: (() => void) | undefined;
let watching = 0;

let asked = 0;
export async function refreshWorkProjects(): Promise<void> {
  // Reads land in the order they were asked: a slow old answer never puts back a project a newer one no longer lists.
  const mine = ++asked;
  try {
    const { projects } = await api<{ projects: WorkProject[] }>("/api/work-projects");
    if (mine !== asked) return;
    // A proxy's holding page answers 200 with no list in it: that is a failed read, tried again like any other.
    if (!Array.isArray(projects)) throw new Error("The projects could not be read.");
    set({ projects, loaded: true, error: null, refused: false });
  } catch (cause) {
    if (mine !== asked) return;
    const status = (cause as { status?: unknown } | null)?.status;
    const refused = status === 401 || status === 403;
    set({ loaded: true, error: cause instanceof Error ? cause.message : String(cause), refused });
    // A read that failed in passing (the server restarting, a dropped connection) is made again while anything shows
    // the list: nothing else would ask until a project next changed.
    clearTimeout(retry);
    if (!refused && watching > 0) retry = setTimeout(() => void refreshWorkProjects(), RETRY_MS);
  }
}

/** Keeps the list current for as long as something shows it; the answer stops that. One listener serves every watcher. */
export function watchWorkProjects(): () => void {
  if (watching++ === 0) {
    stopListening = listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "work-projects") void refreshWorkProjects(); }, onMissedFrames: () => void refreshWorkProjects() });
    void refreshWorkProjects();
  }
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    if (--watching > 0) return;
    clearTimeout(retry);
    stopListening?.();
    stopListening = undefined;
  };
}

/** Names the project the projects page shows (the page itself is opened through the store: `showProjects`). */
export function focusWorkProject(id: string | null): void {
  if (shown.focus !== id || shown.naming) set({ focus: id, naming: false });
}

/** The projects page is being opened to name a new project (New project in the + menu); `false` once it is named or put away. */
export function nameWorkProject(naming = true): void {
  if (shown.naming !== naming || (naming && shown.focus)) set({ naming, ...(naming ? { focus: null } : {}) });
}

/** What is shown now, for whoever is not a component. */
export const currentWorkProjects = (): Shown => shown;

/** Tests and previews say what the server answered. */
export const setWorkProjects = (next: Partial<Shown>): void => set(next);

export function useWorkProjects(): Shown {
  return useSyncExternalStore((watcher) => { watchers.add(watcher); return () => watchers.delete(watcher); }, () => shown, () => shown);
}

const at = (id: string, rest = "") => `/api/work-projects/${encodeURIComponent(id)}${rest}`;
/** Each answers with the server's word on failure (`ApiError`), and the list is read again by the frame the change sends. */
export const workProjectApi = {
  /** `huddle`: the project is made for a group chat, with that chat's bots; asked twice, the server answers with the one project. */
  create: (name: string, huddle?: { groupId: string; botIds: string[] }) => api<{ project: WorkProject }>("/api/work-projects", { method: "POST", body: JSON.stringify(huddle ? { name, huddleGroupId: huddle.groupId, botIds: huddle.botIds } : { name }) }),
  setHuddle: (id: string, groupId: string | null) => api<{ project: WorkProject }>(at(id, "/huddle"), groupId ? { method: "PUT", body: JSON.stringify({ groupId }) } : { method: "DELETE" }),
  patch: (id: string, patch: Partial<Pick<WorkProject, "name" | "description" | "instructions">>) => api(at(id), { method: "PATCH", body: JSON.stringify(patch) }),
  remove: (id: string) => api(at(id), { method: "DELETE" }),
  setBot: (id: string, botId: string, note?: string) => api<{ project: WorkProject }>(at(id, `/bots/${encodeURIComponent(botId)}`), { method: "PUT", body: JSON.stringify(note === undefined ? {} : { note }) }),
  removeBot: (id: string, botId: string) => api<{ project: WorkProject }>(at(id, `/bots/${encodeURIComponent(botId)}`), { method: "DELETE" }),
  open: (id: string, botId: string) => api<{ threadId: string; botId: string }>(at(id, "/conversations"), { method: "POST", body: JSON.stringify({ botId }) }),
  fileUrl: (id: string, name: string) => at(id, `/files/${encodeURIComponent(name)}`),
  async upload(id: string, file: File): Promise<void> {
    const response = await fetch(at(id, `/files/${encodeURIComponent(file.name)}`), { method: "PUT", body: file, headers: { "content-type": "application/octet-stream" }, credentials: "same-origin" });
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? `${response.status} ${response.statusText}`);
  },
  removeFile: (id: string, name: string) => api(at(id, `/files/${encodeURIComponent(name)}`), { method: "DELETE" }),
};

/** The project a conversation belongs to, for whoever shows the open conversation's place. */
export function projectOfThread(projects: readonly WorkProject[], threadId: string | undefined): WorkProject | undefined {
  return threadId ? projects.find((project) => project.threads.some((thread) => thread.threadId === threadId)) : undefined;
}

/** The newest conversation a bot has in a project: the one a press on its row goes back to. */
export function latestProjectThread(project: WorkProject, botId: string): string | undefined {
  return project.threads.filter((thread) => thread.botId === botId).reduce<WorkProject["threads"][number] | undefined>(
    (newest, thread) => (!newest || (thread.startedAt ?? 0) >= (newest.startedAt ?? 0) ? thread : newest), undefined)?.threadId;
}

/** Whether this session is known to have no projects: not an admin's, or the server could not read them. Group chats
 * then stay where they were (the sidebar's own list, made from its + menu), since no project's page can hold them.
 * False while that is not known yet. */
export const projectsUnavailable = (shown: Pick<Shown, "loaded" | "refused" | "error">): boolean => shown.loaded && (shown.refused || Boolean(shown.error));
