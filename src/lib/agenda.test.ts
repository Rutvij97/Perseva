import { describe, expect, it } from "vitest";

import { agendaDays, agendaLines } from "./agenda";
import { addDays, startOfDay, type RoutineCalendarItem } from "./routine-calendar";
import type { Routine, RoutineRun } from "./routines";

const day = startOfDay(new Date(2026, 11, 2, 12).getTime());
const at = (hour: number, minute = 0, offset = 0) => addDays(day, offset) + (hour * 60 + minute) * 60_000;
const routine = (id: string, name = id, botId = "scout") => ({ id, name, botId }) as Routine;
const coming = (id: string, when: number, extra: Partial<RoutineCalendarItem> = {}): RoutineCalendarItem => ({ id: `${id}-${when}`, at: when, durationMinutes: 30, routine: routine(id), run: null, ...extra });
const ran = (id: string, when: number, status: RoutineRun["status"] = "completed"): RoutineCalendarItem => ({
  id: `run-${id}-${when}`, at: when, durationMinutes: 30, routine: routine(id), run: { id: `${id}-${when}`, routineId: id, routineName: id, botId: "scout", scheduledFor: when, status } as RoutineRun,
});

describe("a day of the calendar as a list", () => {
  it("lists each routine in time order", () => {
    expect(agendaLines([coming("nightly", at(23)), coming("pricing", at(10)), ran("inbox", at(7, 30))]).map((line) => [line.name, line.at]))
      .toEqual([["inbox", at(7, 30)], ["pricing", at(10)], ["nightly", at(23)]]);
  });

  it("shows a routine that repeats once for what ran and once for what is to come: its latest run and its next time", () => {
    const lines = agendaLines([ran("poll", at(8)), ran("poll", at(9)), ran("poll", at(10)), coming("poll", at(11)), coming("poll", at(12)), coming("poll", at(13))]);
    expect(lines.map((line) => [line.at, Boolean(line.run), line.times])).toEqual([[at(10), true, 3], [at(11), false, 3]]);
  });

  it("carries the run, the bot and whether the routine waits on the person", () => {
    const [done, waits] = agendaLines([ran("inbox", at(7), "failed"), coming("pricing", at(10), { needsYou: true, routine: routine("pricing", "Competitor pricing", "atlas") })]);
    expect(done!.run?.status).toBe("failed");
    expect(done!.needsYou).toBe(false);
    expect(waits).toMatchObject({ name: "Competitor pricing", botId: "atlas", routineId: "pricing", run: null, needsYou: true, times: 1 });
  });

  it("names a run whose routine was deleted by the name the run kept", () => {
    const [line] = agendaLines([{ ...ran("gone", at(9)), routine: null }]);
    expect(line).toMatchObject({ name: "gone", botId: "scout", routineId: "gone" });
  });

  it("groups by day, leaving out a day with nothing but always showing today", () => {
    const days = agendaDays([coming("pricing", at(10, 0, 2)), coming("nightly", at(23, 0, 2)), coming("friday", at(16, 0, 4))], day, 7, at(12));
    expect(days.map((entry) => [entry.day, entry.lines.map((line) => line.name)])).toEqual([
      [day, []],
      [addDays(day, 2), ["pricing", "nightly"]],
      [addDays(day, 4), ["friday"]],
    ]);
  });

  it("keeps a late-evening time on its own day and nothing beyond the days asked for", () => {
    const days = agendaDays([coming("late", at(23, 55)), coming("early", at(0, 5, 1)), coming("beyond", at(9, 0, 7))], day, 7, at(12));
    expect(days.map((entry) => entry.lines.map((line) => line.name))).toEqual([["late"], ["early"]]);
  });
});
