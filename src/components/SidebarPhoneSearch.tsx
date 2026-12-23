import { Search, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { PhoneChip, PhoneChipItem } from "@/lib/phone-chips";

import { UpdateIndicator } from "./UpdateIndicator";

/** The search field under the phone's Chats title. */
export function SidebarPhoneSearch({ query, onQuery }: { query: string; onQuery: (query: string) => void }) {
  return (
    <div data-sidebar-phone-search className="px-4 pb-2">
      <div className="flex h-11 min-w-0 items-center gap-2 rounded-full bg-composer pl-3.5 pr-1.5 text-ink-secondary ring-1 ring-inset ring-ink/[0.07] focus-within:ring-focus">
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
            className="ui-icon-button ui-icon-button-md shrink-0"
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
    <div role="group" aria-label={t("phone.chips")} data-sidebar-phone-chips className="-mt-1 flex gap-2 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {chips.map((chip) => (
        <button key={chip.id} type="button" data-phone-chip={chip.id} aria-pressed={chip.id === value} onClick={() => onChange(chip.id)}
          className={cn("touch-area flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/60",
            chip.id === value ? "bg-ink text-app" : "bg-composer text-ink ring-1 ring-inset ring-ink/[0.07]")}>
          {chip.label}{chip.count !== undefined && <span className="tabular-nums">{chip.count}</span>}
        </button>
      ))}
    </div>
  );
}
