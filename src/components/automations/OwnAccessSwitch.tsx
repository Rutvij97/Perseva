import { Switch } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";

/** The one choice an automation started from outside has: confined, or the bot's own access. */
export function OwnAccessSwitch({ own, onChange }: { own: boolean; onChange: (own: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <div className="text-[12px] font-medium text-ink-secondary">{t("automations.editor.ownAccess")}</div>
        <div className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t("automations.editor.ownAccessHint")}</div>
      </div>
      <Switch checked={own} onClick={() => onChange(!own)} aria-label={t("automations.editor.ownAccess")} />
    </div>
  );
}
