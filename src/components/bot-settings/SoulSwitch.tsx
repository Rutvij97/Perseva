// Copyright (c) 2026 the Perseva authors.
// The switch in a bot's settings for whether it may revise its own soul. It is saved at once; the server then
// announces the bot again, which is what the rest of the app reads.
import { useEffect, useState } from "react";

import { api, type Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import { Switch } from "../SettingsPrimitives";

/** A switch saved at once. What was just chosen shows immediately and gives way to what the server says when the bot
 * is announced again; a refusal puts it back and is reported. */
export function useSavedSwitch(on: boolean, save: (next: boolean) => Promise<unknown>) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => setChosen(null), [on]);
  const shown = chosen ?? on;
  const toggle = async () => {
    const next = !shown;
    setChosen(next);
    setFailed(false);
    setSaving(true);
    try {
      await save(next);
    } catch {
      setChosen(null);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  return { shown, saving, failed, toggle: () => void toggle() };
}

function SwitchCard({ name, title, hint, on, disabled, save }: { name: string; title: string; hint: string; on: boolean; disabled?: boolean; save: (next: boolean) => Promise<unknown> }) {
  const { shown, saving, failed, toggle } = useSavedSwitch(on, save);
  return (
    <div data-switch-card={name} className="rounded-xl bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-medium text-ink">{title}</div>
          <p className="mt-0.5 text-[13px] leading-relaxed text-ink-secondary">{hint}</p>
        </div>
        <Switch checked={shown} disabled={disabled || saving} aria-label={title} onClick={toggle} />
      </div>
      {failed && <p role="alert" className="mt-2 text-[13px] text-danger">{t("botSettings.switch.failed")}</p>}
    </div>
  );
}

const patch = (bot: Bot, body: Record<string, unknown>) => api(`/api/bots/${encodeURIComponent(bot.id)}`, { method: "PATCH", body: JSON.stringify(body) });
/** Null is how the server is told to go back to what a bot does without the setting. */
export const saveSoulMode = (bot: Bot, mayRevise: boolean) => patch(bot, { soulMode: mayRevise ? null : "locked" });

/** Whether the bot may revise its own soul. */
export function SoulSelfReviseCard({ bot }: { bot: Bot }) {
  return (
    <SwitchCard name="soul" title={t("botSettings.soul.selfRevise", { bot: bot.name })} hint={t("botSettings.soul.selfReviseHint")} on={bot.soulMode !== "locked"}
      save={(next) => saveSoulMode(bot, next)} />
  );
}
