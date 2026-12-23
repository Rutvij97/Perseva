import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FolderOpen } from "lucide-react";
import { type Bot } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { t } from "@/lib/i18n";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { DialogScrim } from "@/components/DialogScrim";

/** A pin is chosen while creating a thread, never by moving the working directory of an existing provider session. */
export function NewTaskFolderDialog({ bot, onClose, onReturnFocus }: { bot: Bot; onClose: () => void; onReturnFocus?: () => void }) {
  const { dispatch } = useStoreRef();
  const [cwd, setCwd] = useState(bot.cwd ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const dialog = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = () => { if (!pending.current) onClose(); };
  useModalDialog(dialog, close);
  const returnFocus = useRef(onReturnFocus);
  returnFocus.current = onReturnFocus;
  useEffect(() => () => { returnFocus.current?.(); }, []);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (saving) dialog.current?.focus();
    else if (error) input.current?.focus();
  }, [saving, error]);

  return createPortal(<DialogScrim data-thread-overlay
    onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div ref={dialog} role="dialog" tabIndex={-1} aria-modal="true" aria-label={t("task.folder.new")} aria-busy={saving || undefined}
      className="ui-modal w-full max-w-[420px] p-5 text-ink">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold"><FolderOpen size={16} />{t("task.folder.new")}</h2>
      <p id="new-task-folder-description" className="mt-2 text-[13px] leading-relaxed text-ink-secondary">{t("task.folder.detail")}</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!cwd.trim() || pending.current) return;
        pending.current = true;
        setSaving(true);
        setError(null);
        const currentProject = bot.tasks?.find((task) => task.threadId === bot.threadId)?.projectId;
        const projectId = bot.projects?.find((project) => project.id === currentProject)?.id;
        dispatch({ type: "newTask", botId: bot.id, projectId, cwd: cwd.trim(), onCreated: onClose,
          onError: (message) => { pending.current = false; setSaving(false); setError(message); } });
      }}>
        <label className="mt-4 block text-[12px] text-ink-secondary">{t("task.folder.path")}
          <input ref={input} value={cwd} disabled={saving} aria-describedby="new-task-folder-description" autoComplete="off" spellCheck={false}
            onChange={(event) => { setCwd(event.target.value); setError(null); }} placeholder={t("task.folder.placeholder")}
            className="ui-field mt-1 font-mono" />
        </label>
        {error && <p role="alert" className="mt-2 text-[12px] text-danger">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={close} className="ui-button ui-button-quiet">{t("common.cancel")}</button>
          <button type="submit" disabled={saving || !cwd.trim()} className="ui-button ui-button-primary">{t(saving ? "task.folder.creating" : "task.newShort")}</button>
        </div>
      </form>
    </div>
  </DialogScrim>, document.body);
}
