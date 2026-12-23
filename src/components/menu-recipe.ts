export const MENU_SHEET = "menu-sheet popover-surface flex flex-col gap-1 rounded-[var(--radius-menu)] border border-hairline/50 bg-menu p-1.5 shadow-menu [&_svg.lucide]:shrink-0 [&_svg.lucide]:stroke-[1.5]";

export const MENU_ITEM = "flex min-h-[30px] touch:min-h-11 w-full shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-2 py-1 text-left text-[14px] leading-[18px] hover:bg-menu-hover focus-visible:bg-menu-hover active:bg-ink/[0.08]";

export const MENU_ITEM_SEPARATOR = "mx-2 my-[5px] h-[0.5px] shrink-0 bg-ink/10";

export const MENU_HEADING = "px-2 pb-0.5 pt-1.5 text-[12px] font-medium leading-4 text-ink-tertiary";

export const MENU_ROW =
  "group flex h-[30px] w-full min-w-0 shrink-0 items-center gap-2 rounded-md px-2 text-left text-[14px] leading-[18px] text-ink hover:bg-menu-hover focus:bg-menu-hover active:bg-ink/[0.08] disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent touch:h-11";

/** Simple mode's rows pair a model name with a second line, so they grow with it instead of clipping at 30px. */
export const SIMPLE_MENU_ROW =
  "group flex min-h-[30px] w-full min-w-0 shrink-0 items-center gap-2 rounded-md px-2 py-1 text-left text-[14px] leading-[18px] text-ink hover:bg-menu-hover focus:bg-menu-hover active:bg-ink/[0.08] disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent touch:min-h-11";

export const SIMPLE_MENU_META = "min-w-0 max-w-full truncate text-[12px] leading-4 text-ink-tertiary";

export const MENU_LINE = "flex h-[30px] w-full min-w-0 shrink-0 items-center gap-2 px-2 text-[14px] leading-[18px] touch:h-11";

export const MENU_GUTTER = "flex size-4 shrink-0 items-center justify-center";

export const MENU_META = "min-w-0 max-w-[45%] shrink truncate text-[12px] leading-4 text-ink-tertiary";

export const MENU_LABEL = "flex h-6 shrink-0 items-end gap-2 px-2 pb-0.5 text-[12px] font-medium leading-4 text-ink-tertiary";

export const MENU_SEPARATOR = MENU_ITEM_SEPARATOR;

export const MENU_NOTE = "px-2 py-1 text-[12px] leading-4 text-ink-tertiary";

export const MENU_ICON = "shrink-0 text-ink-secondary";

export const MENU_TRAILING = "shrink-0 text-ink-tertiary rtl:-scale-x-100";

export const MENU_STROKE = 1.75;
