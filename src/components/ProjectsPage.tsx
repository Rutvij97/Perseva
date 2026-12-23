// Projects: one of the app's fixed places. The page lists them; one opened shows its chats (its Huddle first: the one
// group chat with all of its bots), its bots, its files and its instructions.
import { CARD_SURFACE } from "@/lib/surfaces";
import { EmptyState } from "@/components/EmptyState";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, FolderKanban, Plus, Trash2, Upload, UsersRound } from "lucide-react";

import { cn } from "@/lib/cn";
import { SEGMENTS, segment } from "@/lib/segments";
import { tabKeys } from "@/lib/tab-keys";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { huddleName, huddleOf, projectChats, type ProjectChat } from "@/lib/project-chats";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { focusWorkProject, nameWorkProject, refreshWorkProjects, useWorkProjects, watchWorkProjects, workProjectApi, type WorkProject } from "@/lib/work-projects";
import { api } from "@/state/api";
import { useStore, type Bot, type Group } from "@/state/store";
import { BotAvatar } from "./Avatar";
import { ProjectBots } from "./ProjectBots";
import { PHONE_TOP_BUTTON } from "./SidebarSimpleTop";
import { askToConfirm } from "@/components/ConfirmQuestions";

const FIELD = "ui-field";
const QUIET = "ui-button";
const PRIMARY = "ui-button ui-button-primary";
const ICON = "ui-icon-button shrink-0 touch:size-11";
const ROW = "flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-raised/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60 not-first:border-t not-first:border-hairline/50";
const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

type Tab = "chats" | "bots" | "files" | "instructions";
const TABS: Array<{ id: Tab; label: LocaleKey }> = [
  { id: "chats", label: "projects.tab.chats" }, { id: "bots", label: "projects.bots" }, { id: "files", label: "projects.files" }, { id: "instructions", label: "projects.instructions" },
];

/** The project's own picture: its emoji, or the app's project icon. */
function Mark({ project, large = false }: { project: Pick<WorkProject, "emoji">; large?: boolean }) {
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center rounded-xl bg-raised text-ink-secondary", large ? "size-10 text-[20px]" : "size-9 text-[18px]")}>
      {project.emoji || <FolderKanban size={large ? 20 : 18} strokeWidth={1.75} />}
    </span>
  );
}

/** A few faces side by side, then how many more. */
function Faces({ bots, max = 3 }: { bots: Bot[]; max?: number }) {
  if (bots.length === 0) return null;
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center -space-x-1.5">
      {bots.slice(0, max).map((bot) => <span key={bot.id} className="rounded-full ring-2 ring-surface"><BotAvatar bot={bot} state="happy" size={22} animated={false} /></span>)}
      {bots.length > max && <span className="flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-raised px-1 text-[11px] font-medium text-ink-secondary ring-2 ring-surface">+{bots.length - max}</span>}
    </span>
  );
}

/** One field of a project that is saved when the person says so: the text typed stays if the save fails. */
function Saved({ value, rows, label, onSave }: { value: string; rows: number; label: string; onSave: (text: string) => Promise<unknown> }) {
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const last = useRef(value);
  useEffect(() => { if (last.current !== value) { last.current = value; setText(value); } }, [value]);
  return (
    <div className="space-y-2">
      <textarea aria-label={label} rows={rows} value={text} onChange={(event) => setText(event.target.value)} className={cn(FIELD, "resize-y leading-relaxed")} />
      <button type="button" disabled={busy || text === value} onClick={() => { setBusy(true); void onSave(text).finally(() => setBusy(false)); }} className={PRIMARY}>{t("common.save")}</button>
    </div>
  );
}

/** The project's name and its one-line description, saved together. */
function About({ project, onSave }: { project: Pick<WorkProject, "name" | "description">; onSave: (about: { name: string; description: string }) => Promise<unknown> }) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(project.name), [project.name]);
  useEffect(() => setDescription(project.description), [project.description]);
  const changed = name !== project.name || description !== project.description;
  return (
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); setBusy(true); void onSave({ name, description }).finally(() => setBusy(false)); }}>
      <input aria-label={t("projects.name")} value={name} onChange={(event) => setName(event.target.value)} className={FIELD} />
      <textarea aria-label={t("projects.description")} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} className={cn(FIELD, "resize-y leading-relaxed")} />
      <button type="submit" disabled={busy || !changed || !name.trim()} className={PRIMARY}>{t("common.save")}</button>
    </form>
  );
}

function Part({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="ui-card p-4">
      <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
      {hint && <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Files({ project, run }: { project: WorkProject; run: (work: Promise<unknown>) => Promise<unknown> }) {
  const upload = useRef<HTMLInputElement>(null);
  return (
    <>
      {project.files.length > 0 && (
        <ul data-project-files className="space-y-1">
          {project.files.map((file) => (
            <li key={file.name} className="flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{file.name}</span>
              <span className="shrink-0 text-[12px] text-ink-secondary">{size(file.bytes)}</span>
              <a href={workProjectApi.fileUrl(project.id, file.name)} download={file.name} title={t("projects.download")} aria-label={t("projects.downloadFile", { name: file.name })} className={ICON}><Download size={15} aria-hidden="true" /></a>
              <button type="button" title={t("common.delete")} aria-label={t("projects.deleteFile", { name: file.name })} onClick={async () => { if (await askToConfirm(t("projects.confirmDeleteFile", { name: file.name }), { danger: true })) void run(workProjectApi.removeFile(project.id, file.name)); }} className={ICON}><Trash2 size={15} aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
      <input ref={upload} type="file" multiple hidden onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ""; void run((async () => { for (const file of files) await workProjectApi.upload(project.id, file); })()); }} />
      <button type="button" data-project-add-files onClick={() => upload.current?.click()} className={cn(QUIET, project.files.length > 0 && "mt-3")}><Upload size={14} aria-hidden="true" />{t("projects.addFiles")}</button>
    </>
  );
}

function ChatRow({ chat, onOpen }: { chat: ProjectChat; onOpen: () => void }) {
  return (
    <button type="button" data-project-chat={chat.threadId} onClick={onOpen} className={ROW}>
      <BotAvatar bot={chat.bot} state="happy" size={32} animated={false} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px] font-medium leading-5 text-ink">{chat.title}</span>
        <span className="truncate text-[13px] leading-[18px] text-ink-secondary">{chat.working ? t("projects.chat.working", { name: chat.bot.name }) : chat.bot.name}</span>
      </span>
      {chat.unread && <span aria-label={t("projects.chat.unread")} data-project-chat-unread className="size-2 shrink-0 rounded-full bg-accent" />}
      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
    </button>
  );
}

function Detail({ project, bots, groups, onBack, fail }: { project: WorkProject; bots: Bot[]; groups: Group[]; onBack: () => void; fail: (cause: unknown) => void }) {
  const { state, dispatch } = useStore();
  const phone = useMediaQuery(PHONE_LAYOUT, false);
  const [tab, setTab] = useState<Tab>("chats");
  const [opening, setOpening] = useState(false);
  // An answer that comes back after the person has left this project opens nothing.
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const run = (work: Promise<unknown>) => work.catch(fail);
  const members = project.botIds.map((id) => bots.find((bot) => bot.id === id)).filter((bot): bot is Bot => Boolean(bot));
  const huddle = huddleOf(project, groups);
  const chats = projectChats(project, bots);
  // Switching to a conversation shows its bot by itself: one step, not the bot first and the conversation after.
  const openChat = (botId: string, threadId: string) => dispatch({ type: "switchTask", botId, threadId });
  /** The Huddle is made the first time it is opened: a group chat of the project's bots, named for the project. */
  const openHuddle = () => {
    if (huddle) return dispatch({ type: "select", id: huddle.id });
    if (opening || members.length < 1) return;
    setOpening(true);
    void (async () => {
      const { group } = await api<{ group: Group }>("/api/groups", { method: "POST", body: JSON.stringify({ name: huddleName(project.name), memberIds: members.map((bot) => bot.id) }) });
      dispatch({ type: "groupPatched", group });
      // A link that fails (someone else opened this project's Huddle in the same moment, an answer lost on the way) never
      // deletes the room: by then it may hold messages. The projects are read again, and a room left with no project is
      // listed in the sidebar and given one of its own by the server.
      try { await workProjectApi.setHuddle(project.id, group.id); }
      catch (error) { void refreshWorkProjects(); throw error; }
      if (here.current) dispatch({ type: "select", id: group.id });
    })().catch(fail).finally(() => setOpening(false));
  };
  /** A bot put in or taken out of the project is put in or taken out of its Huddle too. */
  const membersChanged = (botIds: string[]) => { if (huddle && botIds.length > 0) dispatch({ type: "patchGroup", groupId: huddle.id, patch: { memberIds: botIds } }); };
  const remove = async () => {
    // Deleting a project never deletes a group chat: its Huddle goes back to the sidebar's group chats.
    if (!await askToConfirm(t(huddle ? "projects.confirmDeleteWithHuddle" : "projects.confirmDelete", { name: project.name }), { danger: true })) return;
    void run(workProjectApi.remove(project.id).then(() => onBack()));
  };
  const activeThread = state.bots.find((bot) => bot.id === state.selectedId)?.threadId;
  const newChat = members.length === 1
    ? () => { if (opening) return; setOpening(true); void run(workProjectApi.open(project.id, members[0]!.id).then((opened) => { if (here.current) openChat(opened.botId, opened.threadId); })).finally(() => setOpening(false)); }
    : () => setTab("bots");

  return (
    <>
      <header className="shrink-0 border-b border-hairline/35 px-4 py-3 max-md:pt-2">
        <div className="flex items-center gap-3">
          <button type="button" aria-label={t("projects.all")} title={t("projects.all")} onClick={onBack} className={cn(ICON, "-ml-1.5")}><ChevronLeft size={18} aria-hidden="true" /></button>
          <Mark project={project} large />
          <div className="min-w-0 flex-1">
            <h1 data-project-title className="truncate text-[17px] font-semibold leading-6 text-ink">{project.name}</h1>
            {project.description && <p className="truncate text-[13px] leading-[18px] text-ink-secondary">{project.description}</p>}
          </div>
          {members.length > 0 && (phone
            ? <button type="button" data-project-new-chat onClick={newChat} aria-label={t("projects.newChat")} title={t("projects.newChat")} className={PHONE_TOP_BUTTON}><Plus size={20} strokeWidth={2} aria-hidden="true" /></button>
            : <button type="button" data-project-new-chat onClick={newChat} className={PRIMARY}><Plus size={15} aria-hidden="true" />{t("projects.newChat")}</button>)}
        </div>
        <div role="tablist" aria-label={project.name} data-project-tabs onKeyDown={tabKeys} className={cn(SEGMENTS, "mt-3 md:w-fit")}>
          {TABS.map((one) => (
            <button key={one.id} type="button" role="tab" data-project-tab={one.id} aria-selected={tab === one.id} tabIndex={tab === one.id ? 0 : -1} onClick={() => setTab(one.id)}
              className={segment(tab === one.id)}>
              {t(one.label)}{one.id === "bots" && members.length > 0 && <span className="tabular-nums"> · {members.length}</span>}{one.id === "files" && project.files.length > 0 && <span className="tabular-nums"> · {project.files.length}</span>}
            </button>
          ))}
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <div role="tabpanel" aria-label={t(TABS.find((one) => one.id === tab)!.label)} className="min-w-0 flex-1 overflow-y-auto p-4">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
            {tab === "chats" && (
              <>
                <div className={CARD_SURFACE}>
                  <button type="button" data-project-huddle={huddle ? huddle.id : "new"} disabled={!huddle && (members.length < 1 || opening)} aria-busy={opening || undefined} onClick={openHuddle} className={cn(ROW, "disabled:opacity-50 disabled:hover:bg-transparent")}>
                    <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-raised text-ink-secondary"><UsersRound size={17} strokeWidth={1.75} /></span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex items-center gap-2 truncate text-[14px] font-medium leading-5 text-ink">{t("projects.huddle")}<span className="rounded-full bg-raised px-1.5 text-[12px] font-normal leading-[18px] text-ink-secondary">{t("projects.huddle.tag")}</span></span>
                      <span className="truncate text-[13px] leading-[18px] text-ink-secondary">{huddle ? (huddle.memberIds.length === 1 ? t("projects.huddle.withOne") : t("projects.huddle.with", { count: huddle.memberIds.length })) : members.length < 1 ? t("projects.huddle.needsTwo") : members.length === 1 ? t("projects.huddle.startOne") : t("projects.huddle.start", { count: members.length })}</span>
                    </span>
                    <Faces bots={huddle ? huddle.memberIds.map((id) => bots.find((bot) => bot.id === id)).filter((bot): bot is Bot => Boolean(bot)) : members} />
                    {huddle?.unread && <span aria-label={t("projects.chat.unread")} data-project-chat-unread className="size-2 shrink-0 rounded-full bg-accent" />}
                    <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                  </button>
                </div>
                {chats.length > 0
                  ? <div data-project-chats className={CARD_SURFACE}>{chats.map((chat) => <ChatRow key={chat.threadId} chat={chat} onOpen={() => openChat(chat.bot.id, chat.threadId)} />)}</div>
                  : <div data-project-no-chats><EmptyState hint={members.length === 0 ? t("projects.noChatsNoBots") : t("projects.noChats")} /></div>}
                {members.length === 0 && <button type="button" onClick={() => setTab("bots")} className={cn(QUIET, "self-start")}><UsersRound size={14} aria-hidden="true" />{t("projects.manageBots")}</button>}
              </>
            )}
            {tab === "bots" && (
              <Part title={t("projects.bots")} hint={t("projects.botsPress")}>
                <ProjectBots project={project} bots={bots} activeThread={state.activeView === "chat" ? activeThread : undefined} onOpen={openChat} fail={fail} onMembers={membersChanged} />
                {members.length > 0 && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-[13px] text-ink-secondary hover:text-ink">{t("projects.botNotes")}</summary>
                    <ul className="mt-2 space-y-3">
                      {members.map((bot) => (
                        <li key={bot.id}>
                          <p className="mb-1 text-[13px] font-medium text-ink">{bot.name}</p>
                          <Saved label={t("projects.botNote", { name: bot.name })} rows={2} value={project.notes[bot.id] ?? ""} onSave={(note) => run(workProjectApi.setBot(project.id, bot.id, note))} />
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </Part>
            )}
            {tab === "files" && <Part title={t("projects.files")} hint={t("projects.filesHint")}><Files project={project} run={run} /></Part>}
            {tab === "instructions" && (
              <>
                <Part title={t("projects.instructions")} hint={t("projects.instructionsHint")}>
                  <Saved label={t("projects.instructions")} rows={9} value={project.instructions} onSave={(instructions) => run(workProjectApi.patch(project.id, { instructions }))} />
                </Part>
                <Part title={t("projects.about")}>
                  <About project={project} onSave={(about) => run(workProjectApi.patch(project.id, about))} />
                </Part>
                <p data-projects-limit className="px-1 text-[12px] leading-relaxed text-ink-tertiary">{t("projects.notSealed")}</p>
                <button type="button" data-project-delete onClick={remove} className={cn(QUIET, "self-start text-danger")}><Trash2 size={14} aria-hidden="true" />{t("projects.delete")}</button>
              </>
            )}
          </div>
        </div>
        {tab === "chats" && (
          <aside aria-label={t("projects.atAGlance")} data-project-glance className="hidden w-[300px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-hairline/40 bg-panel p-4 xl:flex">
            <section>
              <div className="flex items-center px-1 pb-1.5"><span className="flex-1 text-[12px] leading-4 text-ink-secondary">{t("projects.instructions")}</span>
                <button type="button" onClick={() => setTab("instructions")} className="text-[12px] text-accent-text underline-offset-2 hover:underline">{t("botSettings.simple.edit")}</button></div>
              <p className={cn(CARD_SURFACE, "line-clamp-6 whitespace-pre-line px-3 py-2.5 text-[13px] leading-[19px]", project.instructions.trim() ? "text-ink" : "text-ink-secondary")}>{project.instructions.trim() || t("projects.noInstructions")}</p>
            </section>
            <section>
              <div className="flex items-center px-1 pb-1.5"><span className="flex-1 text-[12px] leading-4 text-ink-secondary">{t("projects.files")}</span>
                <button type="button" onClick={() => setTab("files")} className="text-[12px] text-accent-text underline-offset-2 hover:underline">{t("projects.addFiles")}</button></div>
              {project.files.length > 0
                ? <ul className={CARD_SURFACE}>{project.files.slice(0, 6).map((file) => <li key={file.name} className="flex items-center gap-2 px-3 py-2 text-[13px] not-first:border-t not-first:border-hairline/50"><span className="min-w-0 flex-1 truncate text-ink">{file.name}</span><span className="shrink-0 text-[12px] text-ink-secondary">{size(file.bytes)}</span></li>)}</ul>
                : <p className="rounded-xl border border-dashed border-hairline/60 px-3 py-4 text-center text-[13px] leading-[18px] text-ink-secondary">{t("projects.noFiles")}</p>}
            </section>
          </aside>
        )}
      </div>
    </>
  );
}

/** The list of projects, or the one the person opened. */
export function ProjectsPage() {
  const { state } = useStore();
  const { focus, naming, projects, loaded, error } = useWorkProjects();
  const phone = useMediaQuery(PHONE_LAYOUT, false);
  const [name, setName] = useState("");
  const setNaming = nameWorkProject;
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => watchWorkProjects(), []);
  const project = projects.find((one) => one.id === focus) ?? null;
  const fail = (cause: unknown) => setFailure(cause instanceof Error ? cause.message : String(cause));
  const create = () => {
    const wanted = name.trim();
    if (!wanted) return;
    void workProjectApi.create(wanted).then((made) => { setName(""); setNaming(false); setFailure(null); focusWorkProject(made.project.id); }, fail);
  };
  const botsOf = (one: WorkProject) => one.botIds.map((id) => state.bots.find((bot) => bot.id === id)).filter((bot): bot is Bot => Boolean(bot));
  const problem = failure ?? error;
  return (
    <main data-projects-page className="flex h-full min-w-0 flex-1 flex-col bg-app animate-workspace-in">
      {project ? (
        <>
          {problem && <p role="alert" className="shrink-0 border-b border-warning/30 bg-warning/10 px-4 py-2 text-[13px] text-warning">{problem}</p>}
          <Detail key={project.id} project={project} bots={state.bots} groups={state.groups} onBack={() => { setFailure(null); focusWorkProject(null); }} fail={fail} />
        </>
      ) : (
        <>
          <header className="flex shrink-0 items-center gap-3 border-b border-hairline/35 px-4 py-3 max-md:border-b-0 max-md:py-0">
            <h1 className="flex-1 text-[17px] font-semibold leading-6 text-ink max-md:flex max-md:h-16 max-md:items-center max-md:text-[22px]">{t("projects.title")}</h1>
            {phone
              ? <button type="button" data-projects-new onClick={() => setNaming(true)} aria-label={t("projects.new")} title={t("projects.new")} className={PHONE_TOP_BUTTON}><Plus size={20} strokeWidth={2} aria-hidden="true" /></button>
              : <button type="button" data-projects-new onClick={() => setNaming(true)} className={PRIMARY}><Plus size={15} aria-hidden="true" />{t("projects.new")}</button>}
          </header>
          {problem && <p role="alert" className="shrink-0 border-b border-warning/30 bg-warning/10 px-4 py-2 text-[13px] text-warning">{problem}</p>}
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
              {naming && (
                <form data-projects-name className="flex gap-2" onSubmit={(event) => { event.preventDefault(); create(); }}>
                  <input autoFocus={naming} value={name} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setNaming(false); setName(""); } }} maxLength={80} placeholder={t("projects.newName")} aria-label={t("projects.newName")} className={FIELD} />
                  <button type="submit" disabled={!name.trim()} className={cn(PRIMARY, "shrink-0")}>{t("projects.create")}</button>
                </form>
              )}
              {loaded && projects.length === 0 && (
                <div data-projects-empty className="mx-auto flex max-w-[22rem] flex-col items-center px-4 py-10 text-center">
                  <FolderKanban size={22} strokeWidth={1.5} aria-hidden="true" className="text-ink-tertiary" />
                  <p className="mt-3 text-[13px] leading-[19px] text-ink-secondary">{t("projects.empty")}</p>
                </div>
              )}
              {projects.length > 0 && (
                <ul aria-label={t("projects.title")} className={CARD_SURFACE}>
                  {projects.map((one) => {
                    const members = botsOf(one);
                    return (
                      <li key={one.id} className="not-first:border-t not-first:border-hairline/50">
                        <button type="button" data-project={one.id} onClick={() => { setFailure(null); focusWorkProject(one.id); }} className={cn(ROW, "not-first:border-t-0")}>
                          <Mark project={one} />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-[15px] font-medium leading-5 text-ink">{one.name}</span>
                            <span className="truncate text-[13px] leading-[18px] text-ink-secondary">{one.description || t("projects.summary", { bots: members.length, chats: one.threads.length + (one.huddleGroupId ? 1 : 0) })}</span>
                          </span>
                          <Faces bots={members} />
                          <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </main>
  );
}
