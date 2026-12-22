// The Team page read as lists. Departments: a card for each, with its bots, its shared instructions and its memory.
// All bots: every bot in one list. (The map is the canvas, TeamCanvas.)
import { BookOpen, Brain, ChevronRight, MoreHorizontal, Pencil, Trash2, Users } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { TeamMapSection } from "@/lib/team-map";
import type { Bot } from "@/state/store";
import { BotAvatar } from "./Avatar";

export type TeamView = "departments" | "map" | "all";
export const TEAM_VIEWS: readonly TeamView[] = ["departments", "map", "all"];

const CARD = "rounded-xl border border-hairline/50 bg-card";
// The rows are clipped to the card's corners; the header is not, so its menu can hang below the card.
const CLIP = "overflow-hidden rounded-b-xl";
const ROW = "flex w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors hover:bg-raised/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60";
const LINE = "border-t border-hairline/50";
const MENU_ITEM = "flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-[13px] text-ink hover:bg-control";

function BotRow({ bot, detail, chief = false, onOpen }: { bot: Bot; detail?: string; chief?: boolean; onOpen: (bot: Bot) => void }) {
  return (
    <button type="button" data-team-bot={bot.id} onClick={() => onOpen(bot)} className={ROW}>
      <BotAvatar bot={bot} state="happy" size={28} animated={false} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px] font-medium leading-5 text-ink">{bot.name}</span>
        {(chief || bot.title) && <span className="truncate text-[12px] leading-4 text-ink-secondary">{chief ? t("team.view.chief") : bot.title}</span>}
      </span>
      {detail && <span className="shrink-0 truncate text-[12px] text-ink-secondary">{detail}</span>}
    </button>
  );
}

/** A card a department. `canManage`: this person may rename it, change its bots and edit what its bots share. */
export function TeamDepartments({ sections, canManage, onOpen, onInstructions, onMemory, onEditTeam, onDeleteTeam }: {
  sections: TeamMapSection<Bot>[];
  canManage: boolean;
  onOpen: (bot: Bot) => void;
  onInstructions: (section: string, label: string) => void;
  onMemory: (section: string, label: string) => void;
  onEditTeam: (section: string, rename?: boolean) => void;
  onDeleteTeam: (section: string) => void;
}) {
  const shown = sections.filter((section) => section.key !== "" || section.chiefs.length + section.members.length > 0);
  return (
    <div data-team-departments className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
      <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr))]">
        {shown.map((section) => {
          const bots = [...section.chiefs, ...section.members];
          return (
            <section key={section.key} data-team-department={section.key} aria-label={section.name} className={CARD}>
              <header className="flex min-h-11 items-center gap-2 px-4 py-2">
                <h2 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{section.name}</h2>
                <span className="shrink-0 text-[12px] tabular-nums text-ink-secondary">{bots.length}</span>
                {canManage && (
                  <details className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.removeAttribute("open"); }}
                    onKeyDown={(event) => { if (event.key === "Escape") { event.currentTarget.removeAttribute("open"); event.currentTarget.querySelector("summary")?.focus(); } }}>
                    <summary aria-label={t("canvas.manageTeam", { name: section.name })} title={t("canvas.manageTeam", { name: section.name })}
                      className="flex size-7 cursor-pointer list-none items-center justify-center rounded-lg text-ink-secondary hover:bg-raised hover:text-ink [&::-webkit-details-marker]:hidden touch:size-10"><MoreHorizontal size={16} aria-hidden="true" /></summary>
                    <div className="absolute right-0 top-full z-40 mt-1 w-56 rounded-xl border border-hairline/60 bg-panel p-1.5 shadow-xl" onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>
                      <button type="button" className={MENU_ITEM} onClick={() => onEditTeam(section.key)}><Users size={14} aria-hidden="true" />{t("team.moveTo", { name: section.name })}</button>
                      {section.key && <button type="button" className={MENU_ITEM} onClick={() => onEditTeam(section.key, true)}><Pencil size={14} aria-hidden="true" />{t("team.rename")}</button>}
                      {section.key && <button type="button" className={cn(MENU_ITEM, "hover:text-danger")} onClick={() => onDeleteTeam(section.key)}><Trash2 size={14} aria-hidden="true" />{t("team.delete")}</button>}
                    </div>
                  </details>
                )}
              </header>
              <div className={CLIP}>
              {bots.length === 0
                ? <p className={cn(LINE, "px-4 py-3 text-[13px] text-ink-secondary")}>{t("team.view.noBots")}</p>
                : bots.map((bot) => <div key={bot.id} className={LINE}><BotRow bot={bot} chief={bot.chiefOfStaff === true} onOpen={onOpen} /></div>)}
              {canManage && (
                <>
                  <button type="button" data-team-rules onClick={() => onInstructions(section.key, section.name)} aria-label={t("team.instructionsEdit", { name: section.name })} className={cn(ROW, LINE, "min-h-10 py-2")}>
                    <BookOpen size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" /><span className="min-w-0 flex-1 truncate text-[13px] text-ink">{t("team.instructions")}</span><ChevronRight size={15} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                  </button>
                  <button type="button" data-team-memory onClick={() => onMemory(section.key, section.name)} aria-label={t("team.memoryFor", { name: section.name })} className={cn(ROW, LINE, "min-h-10 py-2")}>
                    <Brain size={15} aria-hidden="true" className="shrink-0 text-ink-secondary" /><span className="min-w-0 flex-1 truncate text-[13px] text-ink">{t("team.memory")}</span><ChevronRight size={15} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                  </button>
                </>
              )}
              </div>
            </section>
          );
        })}
      </div>
      {shown.length === 0 && <p className="px-4 py-16 text-center text-[13px] text-ink-secondary">{t("team.view.empty")}</p>}
    </div>
  );
}

/** Every bot in one list, with its department at the row's end. */
export function TeamAllBots({ sections, onOpen }: { sections: TeamMapSection<Bot>[]; onOpen: (bot: Bot) => void }) {
  const rows = sections.flatMap((section) => [...section.chiefs, ...section.members].map((bot) => ({ bot, department: section.key ? section.name : "" })));
  return (
    <div data-team-all className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
      <div className="mx-auto w-full max-w-3xl">
        {rows.length === 0
          ? <p className="px-4 py-16 text-center text-[13px] text-ink-secondary">{t("team.view.empty")}</p>
          : <div className={cn(CARD, "overflow-hidden")}>{rows.map(({ bot, department }, index) => <div key={bot.id} className={cn(index > 0 && LINE)}><BotRow bot={bot} chief={bot.chiefOfStaff === true} detail={department} onOpen={onOpen} /></div>)}</div>}
      </div>
    </div>
  );
}
