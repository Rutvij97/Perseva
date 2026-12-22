import { BookOpen, Brain, CalendarClock, ChevronRight, Monitor, Puzzle, Sparkles, type LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { type Bot } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { useChatMoreItems } from "../ChatMoreMenu";
import { ModelPicker } from "../ModelPicker";
import type { SidebarMenuItem } from "../SidebarPopoverMenu";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { BotConversations } from "./Conversations";
import type { SimplePageId } from "./page-registry";
import { openBotSettings, usePanelLink } from "./panel-link";
import { TryAsking } from "./TryAsking";
import { CardLabel, RowIcon, rowCls, RowText, usePanelSurface } from "./rows";

type Derived = ReturnType<typeof useBotSettingsDerived>;

export const CONVERSATION_ITEMS = ["find", "start-fresh", "usage", "activity", "inspector"];

/** A ⋯ menu item drawn as a panel row: the same label, icon, value and handler. */
export function ItemRow({ item }: { item: SidebarMenuItem }) {
  // Only the usage value is long text that should wrap; shortcuts and other values keep their full width.
  const wrapsValue = item.key === "usage";
  return (
    <button
      type="button"
      data-panel-item={item.key}
      disabled={item.disabled}
      title={item.title}
      aria-pressed={item.active || undefined}
      onClick={item.onSelect}
      className={cn(rowCls, "w-full rounded-[8px] text-left enabled:hover:bg-ink/[0.04] disabled:cursor-default disabled:opacity-45")}
    >
      <span className="flex size-4 shrink-0 items-center justify-center text-ink-secondary [&_svg]:size-4" aria-hidden="true">
        {item.icon}
      </span>
      <span className={cn("min-w-0 truncate text-[14px] font-medium", !wrapsValue && "flex-1", item.active ? "text-accent-text" : "text-ink")}>{item.label}</span>
      {item.trailing && <span className={cn("flex items-center", wrapsValue ? "min-w-0 flex-1 justify-end text-right" : "shrink-0")}>{item.trailing}</span>}
      {item.key !== "find" && item.key !== "start-fresh" && <ChevronRight size={15} aria-hidden="true" className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />}
    </button>
  );
}

/** One of the six things a bot is made of, as a tile: its name, a line on what is behind it, and one press to open it. */
function Tile({ id, icon: Icon, title, caption, onOpen }: { id: string; icon: LucideIcon; title: string; caption: string; onOpen: () => void }) {
  const surface = usePanelSurface();
  return (
    <button type="button" data-panel-tile={id} onClick={onOpen}
      className={cn(surface, "flex min-h-[76px] flex-col items-start gap-1 px-3 py-2.5 text-left outline-none transition-colors hover:bg-ink/[0.03] focus-visible:ring-2 focus-visible:ring-accent/60")}>
      <span className="flex items-center gap-2 text-[14px] font-medium leading-5 text-ink"><Icon size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-ink-secondary" />{title}</span>
      <span className="text-[12px] leading-4 text-ink-secondary">{caption}</span>
    </button>
  );
}

export function DetailsTab({ bot, derived, onOpen }: {
  bot: Bot;
  derived: Derived;
  onOpen: (page: SimplePageId) => void;
}) {
  const { items } = useChatMoreItems(bot);
  const { dispatch } = useStoreRef();
  const link = usePanelLink();
  // A link that asked for the model itself opens the list, once the panel has drawn: the person lands on the choice,
  // not on a page to search.
  const modelRow = useRef<HTMLDivElement>(null);
  const openModel = link?.anchor === "model" ? link.nonce : null;
  useEffect(() => {
    if (openModel === null) return;
    const timer = setTimeout(() => modelRow.current?.querySelector<HTMLButtonElement>("button")?.click(), 250);
    return () => clearTimeout(timer);
  }, [openModel]);
  const routinesOn = derived.botRoutines.filter((routine) => routine.enabled).length;
  const conversationItems = CONVERSATION_ITEMS.flatMap((key) => items.filter((item) => item.key === key));

  return (
    <div data-panel-tabpanel="details">
      {/* What the bot is made of, each one press away. Soul and Memory open the pages they always had. */}
      <section data-panel-tiles aria-label={t("botPanel.tiles")} className="grid grid-cols-2 gap-2 px-3.5 pb-1 pt-3">
        <Tile id="soul" icon={Sparkles} title={t("botSettings.sections.soul")} caption={t("botPanel.tile.soul")} onOpen={() => openBotSettings(dispatch, "soul", { botId: bot.id })} />
        <Tile id="memory" icon={Brain} title={t("botSettings.sections.memory")} caption={t("botPanel.tile.memory")} onOpen={() => onOpen("memory")} />
        <Tile id="skills" icon={BookOpen} title={t("botSettings.sections.skills")} caption={t("botPanel.tile.skills")} onOpen={() => onOpen("skills")} />
        <Tile id="apps" icon={Puzzle} title={t("sidebar.nav.apps")} caption={t("botPanel.tile.apps")} onOpen={() => onOpen("apps")} />
        <Tile id="routines" icon={CalendarClock} title={t("botSettings.simple.routines")} caption={routinesOn > 0 ? t("botPanel.routinesOn", { count: routinesOn }) : derived.botRoutines.length > 0 ? t("botPanel.tile.routinesOff") : t("botPanel.tile.routinesNone")} onOpen={() => onOpen("routines")} />
        <Tile id="computer" icon={Monitor} title={t("botPanel.tab.computer")} caption={t("botPanel.tile.computer")} onOpen={() => openBotSettings(dispatch, "access", { botId: bot.id })} />
      </section>
      {/* One row style down the rest of the tab: flat rows under quiet labels, no cards. */}
      <section data-panel-card="model" className="pt-2">
        <div ref={modelRow} data-panel-row="model" className={cn(rowCls, "rounded-[8px]")}>
          <ModelPicker
            bot={bot}
            contained
            threadId={bot.threadId}
            label={<span className="flex shrink-0 items-center gap-2.5"><RowIcon icon={Sparkles} /><RowText title={t("model.simple.model")} /></span>}
          />
        </div>
      </section>

      <BotConversations bot={bot} />

      <TryAsking bot={bot} />

      {conversationItems.length > 0 && (
        <section data-panel-card="conversation">
          <CardLabel>{t("botPanel.section.conversation")}</CardLabel>
          {conversationItems.map((item) => <ItemRow key={item.key} item={item} />)}
        </section>
      )}

    </div>
  );
}
