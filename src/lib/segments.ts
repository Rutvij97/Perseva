// One look for every row of segments in the app (the Inbox's lists, a project's tabs, Team's views, the Calendar's
// modes): the same frame, padding, text and chosen state. On a phone the row spans the page and each segment takes
// room in proportion to its label, so a long label is never cut short beside short ones.
import { cn } from "./cn";

/** The frame around the segments. */
export const SEGMENTS = "flex items-center gap-0.5 rounded-full bg-ink/[0.05] p-[3px]";

/** One segment. `spans`: the row fills its container at every width (the Inbox's panel), not only on a phone. */
export const segment = (chosen: boolean, spans = false): string =>
  cn("h-[26px] min-w-0 truncate rounded-full px-3 text-center text-[13px] leading-[18px] transition-colors max-md:flex-auto max-md:px-2 touch:h-9", spans && "flex-auto", chosen ? "bg-ink/[0.1] font-medium text-ink" : "text-ink-secondary hover:text-ink");
