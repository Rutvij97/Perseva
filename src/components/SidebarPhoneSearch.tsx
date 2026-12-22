import { Search, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { PhoneChip, PhoneChipItem } from "@/lib/phone-chips";

import { UpdateIndicator } from "./UpdateIndicator";

/** The search field under the phone's Chats title. The places that used to hide behind a grid button beside it are the
 * tabs at the foot of the screen now (PhoneTabBar). */
export function SidebarPhoneSearch({ query, onQuery }: { query: string; onQuery: (query: string) => void }) {
  return (
    <div data-sidebar-phone-search className="px-4 pb-2">
      <div className="flex h-11 min-w-0 items-center gap-2 rounded-full border border-hairline bg-card pl-3.5 pr-1.5 text-ink-secondary focus-within:border-focus">
        <Search size={17} aria-hidden="true" className="shrink-0" />
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => event.key === "Escape" && onQuery("")}
          placeholder={t("sidebar.search")}
          aria-label={t("sidebar.searchAria")}
          enterKeyHint="search"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-ink-secondary focus:outline-none"
        />
        {query !== "" && (
          <button
            type="button"
            onClick={() => onQuery("")}
            aria-label={t("sidebar.searchClose")}
            className="flex size-7 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
        <UpdateIndicator />
      </div>
    </div>
  );
}

/** The chips under the phone's search: All, Unread, then a department each. One is always chosen. */
export function SidebarPhoneChips({ chips, value, onChange }: { chips: PhoneChipItem[]; value: PhoneChip; onChange: (chip: PhoneChip) => void }) {
  if (chips.length === 0) return null;
  return (
    <div role="group" aria-label={t("phone.chips")} data-sidebar-phone-chips className="flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {chips.map((chip) => (
        <button key={chip.id} type="button" data-phone-chip={chip.id} aria-pressed={chip.id === value} onClick={() => onChange(chip.id)}
          className={cn("flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/60",
            chip.id === value ? "border-ink bg-ink text-app" : "border-hairline bg-card text-ink")}>
          {chip.label}{chip.count !== undefined && <span className="tabular-nums">{chip.count}</span>}
        </button>
      ))}
    </div>
  );
}
