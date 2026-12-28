// Copyright (c) 2026 the Perseva authors.
// The owner's page for clients: invite, choose what each may do, see what they see, read their notes, take it all back.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, ChevronRight, Copy, Loader2, Mail, RefreshCw, X } from "lucide-react";

import { useStore } from "@/state/store";
import { cn } from "@/lib/cn";
import { intlLocale, t } from "@/lib/i18n";
import { useCopyFeedback } from "@/lib/copy-text";
import {
  chatReasonText, CLIENT_CHOICES, clientErrorText, clientsApi, recordText, shareableConversations,
  type ChatReason, type ClientChoice, type ClientLine, type ClientPerson, type ClientRecordLine, type ClientSettings, type ClientShare,
} from "@/lib/clients";
import { openEmailDraft } from "@/lib/app-links";
import { clientInviteMailto } from "@/lib/client-invite-mail";
import { takeShareAsk } from "@/lib/client-share-ask";
import type { LocaleKey } from "@/locales";
import { Select } from "./Select";
import { Card, Switch } from "./SettingsPrimitives";

const inputClass = "ui-field min-w-0";
const quietButton = "ui-button ui-button-quiet ui-button-md";
const when = (at: number) => new Date(at).toLocaleString(intlLocale(), { dateStyle: "medium", timeStyle: "short" });
const choiceText = (choice: ClientChoice) => t(`clients.choice.${choice}` as LocaleKey);
const hintText = (choice: ClientChoice) => t(`clients.hint.${choice}` as LocaleKey);

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <label className={cn("flex min-w-0 flex-col gap-1 text-[12px] text-ink-secondary", className)}>{label}{children}</label>;
}

function Disclosure({ label, name, children, onOpen }: { label: string; name: string; children: ReactNode; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-clients-disclosure={name}>
      <button type="button" aria-expanded={open} onClick={() => { if (!open) onOpen?.(); setOpen(!open); }} className="flex cursor-pointer items-center gap-1 text-[12px] text-ink-secondary hover:text-ink">
        <ChevronRight size={12} className={cn("transition-transform", open && "rotate-90")} />{label}
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  );
}

/** The link, shown once. The owner sends it themself; nothing here sends mail. "Write the email" opens a draft in the
 * owner's own mail app, addressed to the client, for the owner to read and send. */
function InvitationLink({ email, link, insecure, onClose }: { email: string; link: string; insecure: boolean; onClose: () => void }) {
  const { state, copy } = useCopyFeedback(link);
  const draft = clientInviteMailto(email, { subject: t("clients.mail.subject"), body: t("clients.mail.body", { link }) });
  const [noMail, setNoMail] = useState(false);
  return (
    <div data-clients-link className="rounded-lg border border-hairline/40 bg-inset p-3 text-[13px]">
      <div className="mb-1 flex items-center justify-between gap-2 text-ink-secondary">
        <span>{t("clients.link.title", { email })}</span>
        <button type="button" onClick={onClose} aria-label={t("common.close")} title={t("common.close")} className={quietButton}><X size={13} /></button>
      </div>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 select-all break-all text-ink">{link}</code>
        <button type="button" onClick={copy} className={cn(quietButton, "flex shrink-0 items-center gap-1")}>
          {state === "copied" ? <Check size={13} className="text-success" /> : state === "failed" ? <X size={13} className="text-danger" /> : <Copy size={13} />}
          {t(state === "copied" ? "people.copied" : state === "failed" ? "common.copyFailed" : "people.copy")}
        </button>
        {draft && !insecure && (
          <button type="button" data-clients-mail title={t("clients.mail.hint")} onClick={() => { setNoMail(false); void openEmailDraft(draft).catch(() => setNoMail(true)); }} className={cn(quietButton, "flex shrink-0 items-center gap-1")}>
            <Mail size={13} />{t("clients.mail.write")}
          </button>
        )}
      </div>
      {noMail && <p role="alert" data-clients-mail-failed className="mt-2 text-[12px] text-danger">{t("clients.mail.failed")}</p>}
      <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{t("clients.link.hint")}</p>
      {insecure && <p role="alert" data-clients-link-insecure className="mt-2 text-[12px] leading-relaxed text-danger">{t("clients.link.insecure")}</p>}
    </div>
  );
}

function PreviewLine({ line, botName }: { line: ClientLine; botName: string }) {
  if ("notice" in line) return <li className="text-ink-secondary">{t("clients.preview.noAnswer")}</li>;
  if ("activity" in line) return <li className="text-ink-secondary">{line.activity}</li>;
  if ("goal" in line) return <li className="text-ink">{t("clients.preview.goal", { objective: line.goal.objective, done: line.goal.done, total: line.goal.total })}</li>;
  const who = line.from === "you" ? t("clients.preview.client") : line.from === "team" ? t("clients.preview.team") : botName;
  return <li className="min-w-0"><span className="text-ink-secondary">{who}: </span><span className="whitespace-pre-wrap break-words text-ink">{line.text}</span></li>;
}

function ShareRow({ share, act }: { share: ClientShare; act: (run: () => Promise<unknown>) => Promise<boolean> }) {
  const [notes, setNotes] = useState<{ id: string; at: number; text: string }[] | null>(null);
  const [preview, setPreview] = useState<ClientLine[] | null>(null);
  // Each room switch sends the whole list as this row last showed it: a second one waits for the first to save and reload.
  const [savingTools, setSavingTools] = useState(false);
  const loadNotes = () => void clientsApi.notes(share.id).then(setNotes).catch(() => setNotes([]));
  const loadPreview = () => void clientsApi.preview(share.id).then(setPreview).catch(() => setPreview([]));
  const canView = share.choice !== "comment";
  return (
    <li data-clients-share={share.id} className="flex flex-col gap-2 rounded-lg bg-inset p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] text-ink">{share.title || t("clients.share.room")}</div>
          <div className="text-[12px] text-ink-secondary">{share.botName}{share.room ? ` · ${t("clients.share.room")}` : ""} · {share.seenAt ? t("clients.share.seen", { when: when(share.seenAt) }) : t("clients.share.neverSeen")}</div>
        </div>
        <Select size="sm" aria-label={t("clients.invite.choice")} value={share.choice ?? "view"} onChange={(event) => void act(() => clientsApi.changeShare(share.id, { choice: event.target.value as ClientChoice }))}>
          {CLIENT_CHOICES.map((choice) => <option key={choice} value={choice} disabled={choice === "chat" && !share.room}>{choiceText(choice)}</option>)}
        </Select>
        <button type="button" data-clients-revoke onClick={() => void act(() => clientsApi.revokeShare(share.id))} className={quietButton}>{t("clients.share.revoke")}</button>
      </div>
      <p className="text-[12px] text-ink-secondary">{hintText(share.choice ?? "view")}</p>
      {canView && (
        <label className="flex items-center gap-2 text-[12px] text-ink-secondary">
          <Switch checked={share.showToolActivity} aria-label={t("clients.share.toolNames")} onClick={() => void act(() => clientsApi.changeShare(share.id, { showToolActivity: !share.showToolActivity }))} />
          {t("clients.share.toolNames")}
        </label>
      )}
      {share.room && share.choice === "chat" && (["web", "files"] as const).map((tool) => {
        const off = share.off ?? [], never = share.never?.includes(tool) === true, allowed = !never && !off.includes(tool);
        const label = t(tool === "web" ? "clients.share.web" : "clients.share.files");
        return (
          <label key={tool} data-clients-room-tool={tool} className="flex items-center gap-2 text-[12px] text-ink-secondary">
            <Switch checked={allowed} disabled={never || savingTools} aria-label={label} onClick={() => { setSavingTools(true); void act(() => clientsApi.changeShare(share.id, { off: allowed ? [...off, tool] : off.filter((one) => one !== tool) })).finally(() => setSavingTools(false)); }} />
            {never ? t(tool === "web" ? "clients.share.noWeb" : "clients.share.noFiles") : label}
          </label>
        );
      })}
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <Disclosure name="preview" label={t("clients.share.preview")} onOpen={loadPreview}>
          {preview === null ? <Loader2 size={14} className="animate-spin text-ink-secondary" /> : !canView ? <p className="text-[12px] text-ink-secondary">{t("clients.share.previewHidden")}</p>
            : preview.length === 0 ? <p className="text-[12px] text-ink-secondary">{t("clients.share.previewEmpty")}</p>
            : <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto ui-card p-2 text-[12px]">{preview.map((line) => <PreviewLine key={line.id} line={line} botName={share.botName} />)}</ul>}
        </Disclosure>
        {(share.choice === "comment" || share.choice === "view-comment" || share.notes > 0) && (
          <Disclosure name="notes" label={t("clients.share.notes", { count: share.notes })} onOpen={loadNotes}>
            {notes === null ? <Loader2 size={14} className="animate-spin text-ink-secondary" /> : notes.length === 0 ? <p className="text-[12px] text-ink-secondary">{t("clients.share.noNotes")}</p>
              : <ul className="flex flex-col gap-1 text-[12px]">{notes.map((note) => <li key={note.id} className="ui-card p-2"><div className="whitespace-pre-wrap break-words text-ink">{note.text}</div><time className="text-ink-secondary">{when(note.at)}</time></li>)}</ul>}
          </Disclosure>
        )}
      </div>
    </li>
  );
}

function PersonRow({ person, act, onLink }: { person: ClientPerson; act: (run: () => Promise<unknown>) => Promise<boolean>; onLink: (link: string, insecure: boolean) => void }) {
  const [removing, setRemoving] = useState(false);
  const status = person.sessions > 0 ? t("clients.person.sessions", { count: person.sessions }) : person.joinedAt ? t("clients.person.signedOut") : t("clients.person.neverOpened");
  return (
    <li data-clients-person={person.email} className="flex flex-col gap-2 border-t border-hairline/20 pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium text-ink">{person.name ? `${person.name} · ${person.email}` : person.email}</div>
          <div className="text-[12px] text-ink-secondary">{status}{person.linkWaiting ? ` · ${t("clients.person.linkWaiting")}` : ""}</div>
        </div>
        <button type="button" data-clients-new-link onClick={() => void act(async () => { const made = await clientsApi.newLink(person.key); onLink(made.link, made.insecure === true); })} className={quietButton}>{t("clients.person.newLink")}</button>
        <button type="button" data-clients-sign-out disabled={person.sessions === 0} onClick={() => void act(() => clientsApi.signOut(person.key))} className={quietButton}>{t("clients.person.signOut")}</button>
        <button type="button" data-clients-remove onClick={() => setRemoving(true)} className={cn(quietButton, "text-danger hover:text-danger")}>{t("clients.person.remove")}</button>
      </div>
      {removing && (
        <div role="alertdialog" aria-label={t("clients.person.remove")} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setRemoving(false); } }} className="flex flex-wrap items-center gap-2 rounded-lg border border-danger/40 p-3 text-[13px] text-ink">
          <span className="min-w-0 flex-1">{t("clients.person.removeConfirm", { email: person.email })}</span>
          <button type="button" data-clients-remove-yes onClick={() => void act(() => clientsApi.remove(person.key)).then(() => setRemoving(false))} className="ui-button text-danger">{t("clients.person.removeYes")}</button>
          <button type="button" onClick={() => setRemoving(false)} className="ui-button">{t("common.cancel")}</button>
        </div>
      )}
      {person.shares.length > 0 && <ul className="flex flex-col gap-2">{person.shares.map((share) => <ShareRow key={share.id} share={share} act={act} />)}</ul>}
    </li>
  );
}

/** `version` changes each time the page reads the server again, so whether chat is offered is asked again too: the answer
 * depends on the bot's harness and on the setting below, and either may just have changed. */
function InviteForm({ act, onLink, version }: { act: (run: () => Promise<unknown>) => Promise<boolean>; onLink: (email: string, link: string, insecure: boolean) => void; version: number }) {
  const { state } = useStore();
  const bots = state.bots;
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [asked] = useState(takeShareAsk);
  const askedBot = asked ? bots.find((one) => one.id === asked.botId) : undefined;
  const [botId, setBotId] = useState(askedBot?.id ?? bots[0]?.id ?? "");
  const [target, setTarget] = useState(asked && askedBot && shareableConversations(askedBot).some((one) => one.id === asked.threadId) ? asked.threadId : "new");
  const [roomTitle, setRoomTitle] = useState("");
  const [choice, setChoice] = useState<ClientChoice>("view-comment");
  const [chat, setChat] = useState<{ offered: boolean; reason?: ChatReason } | null>(null);
  const [busy, setBusy] = useState(false);
  const bot = bots.find((one) => one.id === botId) ?? bots[0];
  const conversations = bot ? shareableConversations(bot) : [];

  const botIdNow = bot?.id;
  useEffect(() => setChat(null), [botIdNow]);
  useEffect(() => {
    if (!botIdNow) return;
    let current = true;
    void clientsApi.chatOffered(botIdNow).then((answer) => { if (current) setChat(answer); }).catch(() => { if (current) setChat({ offered: false }); });
    return () => { current = false; };
  }, [botIdNow, version]);

  const chatBlocked = target !== "new" ? t("clients.chat.roomOnly") : chat && !chat.offered && chat.reason ? chatReasonText(chat.reason) : null;
  useEffect(() => { if (choice === "chat" && (target !== "new" || (chat && !chat.offered))) setChoice("view-comment"); }, [choice, target, chat]);

  if (!bot) return null;
  const submit = async () => {
    setBusy(true);
    const sent = email.trim();
    const done = await act(async () => {
      const made = await clientsApi.invite({ botId: bot.id, email: sent, ...(name.trim() ? { name: name.trim() } : {}), choice, ...(target === "new" ? (roomTitle.trim() ? { roomTitle: roomTitle.trim() } : {}) : { conversationId: target }) });
      onLink(sent, made.link, made.insecure === true);
    });
    setBusy(false);
    if (done) { setEmail(""); setName(""); setRoomTitle(""); }
  };
  return (
    <form data-clients-invite className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="text-[14px] font-medium text-ink">{t("clients.invite.title")}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("clients.invite.email")}><input name="email" type="email" required autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} /></Field>
        <Field label={t("clients.invite.name")}><input name="name" autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} className={inputClass} /></Field>
        <Field label={t("clients.invite.bot")}>
          <Select name="bot" value={bot.id} onChange={(event) => { setBotId(event.target.value); setTarget("new"); }}>
            {bots.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
          </Select>
        </Field>
        <Field label={t("clients.invite.share")}>
          <Select name="target" value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="new">{t("clients.invite.newRoom")}</option>
            {conversations.map((one) => <option key={one.id} value={one.id}>{one.title ?? t("clients.invite.main")}</option>)}
          </Select>
        </Field>
        {target === "new" && <Field label={t("clients.invite.roomTitle")}><input name="roomTitle" autoComplete="off" value={roomTitle} onChange={(event) => setRoomTitle(event.target.value)} className={inputClass} /></Field>}
        <Field label={t("clients.invite.choice")}>
          <Select name="choice" value={choice} onChange={(event) => setChoice(event.target.value as ClientChoice)}>
            {CLIENT_CHOICES.map((one) => <option key={one} value={one} disabled={one === "chat" && Boolean(chatBlocked)}>{choiceText(one)}</option>)}
          </Select>
        </Field>
      </div>
      <p className="text-[12px] leading-relaxed text-ink-secondary">{hintText(choice)}</p>
      {target !== "new" && choice !== "comment" && <p data-clients-whole-warning className="text-[12px] leading-relaxed text-warning">{t("clients.invite.wholeWarning")}</p>}
      {chatBlocked && (
        <p data-clients-chat-blocked className="text-[12px] leading-relaxed text-ink-secondary">{chatBlocked}</p>
      )}
      <div><button type="submit" disabled={busy || !email.trim()} className="ui-button ui-button-primary">{busy && <Loader2 size={13} className="animate-spin" />}{t("clients.invite.create")}</button></div>
    </form>
  );
}

function ChatSettings({ settings, act }: { settings: ClientSettings; act: (run: () => Promise<unknown>) => Promise<boolean> }) {
  const [limit, setLimit] = useState(String(settings.roomUnitsPerDay));
  useEffect(() => setLimit(String(settings.roomUnitsPerDay)), [settings.roomUnitsPerDay]);
  const saveLimit = () => {
    const units = Number(limit);
    if (!Number.isInteger(units) || units < 0 || units === settings.roomUnitsPerDay) return setLimit(String(settings.roomUnitsPerDay));
    void act(() => clientsApi.saveSettings({ roomUnitsPerDay: units }));
  };
  return (
    <Card title={t("clients.settings.title")}>
      <div data-clients-settings className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] text-ink">{t("clients.settings.anyEngine")}</div>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{t("clients.settings.anyEngineHint")}</p>
          </div>
          <Switch checked={settings.anyEngine} aria-label={t("clients.settings.anyEngine")} onClick={() => void act(() => clientsApi.saveSettings({ anyEngine: !settings.anyEngine }))} />
        </div>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] text-ink">{t("clients.settings.roomLimit")}</div>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{t("clients.settings.roomLimitHint")}</p>
          </div>
          <input name="roomLimit" inputMode="numeric" aria-label={t("clients.settings.roomLimit")} value={limit} onChange={(event) => setLimit(event.target.value.replace(/[^\d]/g, ""))} onBlur={saveLimit}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} className={cn(inputClass, "w-32 text-right tabular-nums")} />
        </div>
      </div>
    </Card>
  );
}

function Record() {
  const [events, setEvents] = useState<ClientRecordLine[] | null>(null);
  return (
    <Card>
      <Disclosure name="record" label={t("clients.record.title")} onOpen={() => void clientsApi.record().then(setEvents).catch(() => setEvents([]))}>
        {events === null ? <Loader2 size={14} className="animate-spin text-ink-secondary" /> : events.length === 0 ? <p className="text-[12px] text-ink-secondary">{t("clients.record.empty")}</p> : (
          <ul className="flex flex-col text-[12px]">
            {events.map((event, index) => (
              <li key={`${event.at}-${index}`} className="grid grid-cols-[auto_1fr] gap-x-3 border-b border-hairline/20 py-1.5">
                <time className="whitespace-nowrap tabular-nums text-ink-secondary">{when(event.at)}</time>
                <span className="min-w-0 break-words text-ink">{recordText(event.what)}{event.person ? ` · ${event.person}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Disclosure>
    </Card>
  );
}

export function ClientsSection() {
  const [people, setPeople] = useState<ClientPerson[] | null>(null);
  const [settings, setSettings] = useState<ClientSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [link, setLink] = useState<{ email: string; link: string; insecure: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextPeople, nextSettings] = await Promise.all([clientsApi.people(), clientsApi.settings()]);
      setPeople(nextPeople);
      setSettings(nextSettings);
      setVersion((was) => was + 1);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  /** Runs one act, shows why it failed if it did, and reads everything again either way: the server is what is true. */
  const act = useCallback(async (run: () => Promise<unknown>) => {
    setFailed(null);
    let done = true;
    try {
      await run();
    } catch (cause) {
      done = false;
      setFailed(clientErrorText(cause));
    }
    await load();
    return done;
  }, [load]);

  return (
    <div data-clients-section className="flex flex-col gap-4">
      <Card title={t("clients.title")} subtitle={t("clients.subtitle")}>
        <div className="flex flex-col gap-4">
          <InviteForm act={act} version={version} onLink={(email, made, insecure) => setLink({ email, link: made, insecure })} />
          {failed && <p role="alert" data-clients-failed className="text-[13px] text-danger">{failed}</p>}
          {link && <InvitationLink email={link.email} link={link.link} insecure={link.insecure} onClose={() => setLink(null)} />}
        </div>
      </Card>
      <Card title={t("clients.list")} action={
        <button type="button" onClick={() => void load()} disabled={loading} aria-label={t("activity.refresh")} title={t("activity.refresh")} className="ui-icon-button ui-icon-button-md shrink-0">
          {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        </button>
      }>
        <div className="flex flex-col gap-3">
          {error && <p role="alert" className="text-[13px] text-danger">{t("clients.error", { message: error })}</p>}
          {!error && people?.length === 0 && <p data-clients-empty className="text-[13px] text-ink-secondary">{t("clients.empty")}</p>}
          {people && people.length > 0 && (
            <ul className="flex flex-col gap-3">
              {people.map((person) => <PersonRow key={person.key} person={person} act={act} onLink={(made, insecure) => setLink({ email: person.email, link: made, insecure })} />)}
            </ul>
          )}
        </div>
      </Card>
      {settings && <ChatSettings settings={settings} act={act} />}
      <Record />
    </div>
  );
}
