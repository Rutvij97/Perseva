// One look for every row of segments in the app (the Inbox's lists, a project's tabs, Team's views, the Calendar's
// modes): the same frame, padding, text and chosen state. On a phone the row spans the page and each segment takes
// room in proportion to its label, so a long label is never cut short beside short ones.
import { cn } from "./cn";

/** The frame around the segments. */
export const SEGMENTS = "flex items-center rounded-lg border border-hairline/50 bg-panel p-0.5";

/** One segment. `spans`: the row fills its container at every width (the Inbox's panel), not only on a phone. */
export const segment = (chosen: boolean, spans = false): string =>
  cn("min-w-0 truncate rounded-md px-3 py-1 text-center text-[13px] font-medium max-md:flex-auto max-md:px-2 touch:py-2", spans && "flex-auto", chosen ? "bg-raised text-ink shadow-sm" : "text-ink-secondary hover:text-ink");
