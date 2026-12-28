import { useId, useState } from "react";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { ACTION_PILL } from "./action-pill";

/** The only bots (by id) and departments (by name) that may use a connection; absent: every bot. */
export type ConnectionOnly = { bots: string[]; teams: string[] };

const LINK = "self-start text-start text-[12px] text-ink-secondary underline underline-offset-2 hover:text-ink";
const toggled = (list: string[], item: string, on: boolean) => (on ? [...list.filter((one) => one !== item), item] : list.filter((one) => one !== item));

/** Who can use one connection: every bot, or the chosen bots and departments. One line until it is opened. */
export function ConnectionUsers({ only, save }: { only: ConnectionOnly | undefined; save: (next: ConnectionOnly | null) => Promise<void> }) {
  const { state } = useStore();
  const name = useId();
  const [draft, setDraft] = useState<ConnectionOnly | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const departments = [...new Set([...(state.sections ?? []), ...state.bots.flatMap((bot) => (bot.section ? [bot.section] : []))])];

  if (draft === undefined) {
    const names = only && [...only.teams.map((team) => t("connection.wholeDepartment", { name: team })), ...only.bots.flatMap((id) => state.bots.find((bot) => bot.id === id)?.name ?? [])];
    return (
      <button type="button" data-connection-users={only ? "some" : "all"} onClick={() => { setDraft(only ?? null); setError(null); }} className={LINK}>
        {t("settings.logins.whoCanUse")}: {!names ? t("settings.logins.allBots") : names.length ? names.join(", ") : t("connection.noBot")}
      </button>
    );
  }

  const chosen = draft ?? { bots: [], teams: [] };
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await save(draft); setDraft(undefined); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); } finally { setBusy(false); }
  };
  return (
    <fieldset data-connection-users="editing" disabled={busy} className="flex flex-col gap-1.5">
      <legend className="mb-1 text-[12px] font-medium text-ink-secondary">{t("settings.logins.whoCanUse")}</legend>
      <label className="flex items-center gap-2 text-[13px] text-ink">
        <input type="radio" name={name} checked={draft === null} onChange={() => setDraft(null)} />
        {t("settings.logins.allBots")}
      </label>
      <label className="flex items-center gap-2 text-[13px] text-ink">
        <input type="radio" name={name} checked={draft !== null} onChange={() => setDraft(only ?? { bots: [], teams: [] })} />
        {t("connection.onlyThese")}
      </label>
      {draft !== null && (
        <div className={cn("ms-6 flex flex-col gap-1", departments.length + state.bots.length > 6 && "max-h-40 overflow-y-auto")}>
          {departments.map((team) => (
            <label key={`team:${team}`} className="flex items-center gap-2 text-[13px] text-ink">
              <input type="checkbox" checked={chosen.teams.includes(team)} onChange={(event) => setDraft({ ...chosen, teams: toggled(chosen.teams, team, event.target.checked) })} />
              <span className="truncate">{t("connection.wholeDepartment", { name: team })}</span>
            </label>
          ))}
          {state.bots.map((bot) => (
            <label key={bot.id} className="flex items-center gap-2 text-[13px] text-ink">
              <input type="checkbox" checked={chosen.bots.includes(bot.id)} onChange={(event) => setDraft({ ...chosen, bots: toggled(chosen.bots, bot.id, event.target.checked) })} />
              <span className="truncate">{bot.name}</span>
            </label>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => void submit()} className={ACTION_PILL}>{busy ? <Loader2 size={14} className="animate-spin" /> : t("common.save")}</button>
        <button type="button" onClick={() => setDraft(undefined)} className={LINK}>{t("common.cancel")}</button>
      </div>
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    </fieldset>
  );
}
