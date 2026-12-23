import type { ComponentType } from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export interface PhoneSettingsGroup {
  id: string;
  label?: string;
  entries: Array<{ id: string; label: string; icon: ComponentType<{ size?: number; className?: string }>; open: () => void }>;
}

/** Settings' first screen on a phone, in both modes: one card of pages under each heading. */
export function PhoneSettingsList({ groups }: { groups: readonly PhoneSettingsGroup[] }) {
  return (
    <nav data-settings-phone-list aria-label={t("settings.title")} className="flex flex-col gap-4">
      {groups.filter((group) => group.entries.length > 0).map((group) => (
        <div key={group.id} className="flex flex-col">
          {group.label && <div data-settings-heading={group.id} className="px-1 pb-1.5 text-[12px] font-medium leading-4 text-ink-secondary">{group.label}</div>}
          <div className="flex flex-col overflow-hidden ui-card">
            {group.entries.map(({ id, label, icon: Icon, open }, index) => (
              <button key={id} type="button" data-settings-page={id} onClick={open}
                className={cn("flex min-h-[52px] cursor-pointer items-center gap-3 px-4 text-left text-[16px] text-ink active:bg-ink/[0.06]", index > 0 && "border-t border-hairline/50")}>
                <Icon size={20} aria-hidden="true" className="shrink-0 text-ink-secondary" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />
              </button>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}
