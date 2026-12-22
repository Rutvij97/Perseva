// The calendar as a list: what each day holds, one line a routine. A routine that runs every few minutes would fill a
// day with lines, so a day shows it once: where it stands now (its latest run) and, on today, when it runs next.
import type { RoutineRun } from "./routines";
import { addDays, startOfDay, type RoutineCalendarItem } from "./routine-calendar";

export interface AgendaLine {
  id: string;
  at: number;
  routineId: string;
  name: string;
  botId: string;
  /** The run this line stands for; null for a time still to come. */
  run: RoutineRun | null;
  /** A time to come of a routine that waits on the person. */
  needsYou: boolean;
  /** How many times the routine has this kind of line that day (already run, or still to come). */
  times: number;
}

export interface AgendaDay {
  /** Local midnight. */
  day: number;
  lines: AgendaLine[];
}

const routineOf = (item: RoutineCalendarItem) => item.routine?.id ?? item.run?.routineId ?? item.id;

/** One day's lines from that day's calendar items, in time order: per routine, its latest run and its next time. */
export function agendaLines(items: readonly RoutineCalendarItem[]): AgendaLine[] {
  const ran = new Map<string, { item: RoutineCalendarItem; times: number }>();
  const coming = new Map<string, { item: RoutineCalendarItem; times: number }>();
  for (const item of items) {
    const id = routineOf(item);
    const kept = item.run ? ran : coming;
    const before = kept.get(id);
    // The latest run, and the earliest time to come.
    const better = !before || (item.run ? item.at > before.item.at : item.at < before.item.at);
    kept.set(id, { item: better ? item : before.item, times: (before?.times ?? 0) + 1 });
  }
  return [...ran.values(), ...coming.values()]
    .map(({ item, times }): AgendaLine => ({
      id: item.id, at: item.at, routineId: routineOf(item), name: item.routine?.name || item.run?.routineName || "",
      botId: item.routine?.botId ?? item.run?.botId ?? "", run: item.run, needsYou: Boolean(item.needsYou), times,
    }))
    .sort((left, right) => left.at - right.at);
}

/** `count` days from `from`, each with its lines; a day with nothing is left out, except today. */
export function agendaDays(items: readonly RoutineCalendarItem[], from: number, count: number, now = Date.now()): AgendaDay[] {
  const today = startOfDay(now);
  return Array.from({ length: count }, (_, index) => addDays(startOfDay(from), index))
    .map((day) => ({ day, lines: agendaLines(items.filter((item) => item.at >= day && item.at < addDays(day, 1))) }))
    .filter((entry) => entry.lines.length > 0 || entry.day === today);
}
