import { useCallback, useEffect, useMemo, useState } from "react";

import { agendaDays, agendaLines } from "@/lib/agenda";
import type { CalendarCall } from "@/lib/calendar-calls";
import { botInDepartment } from "@/lib/department-filter";
import { t } from "@/lib/i18n";
import { addDays, projectCalls, projectedRoutineItems, scheduleAt, startOfDay, startOfWeek } from "@/lib/routine-calendar";
import { resetMarkers, useEngineLimits, type ResetMarker } from "@/lib/limit-resets";
import { automationsFrom, automationStatus, type Automation } from "@/lib/automations";
import type { RoutineRun } from "@/lib/routines";
import { api, useStore } from "@/state/store";
import { useRoutineRunsFrom } from "@/state/older-routine-runs";
import { schedulableBots, useTeamPeople } from "@/state/team-people";
import { CalendarGrid, EventDetails, EventEditor, QuickComposer, type CalendarEventItem, type EventKind, type EventSeed } from "../RoutineCalendarPage";
import type { ResetDrop } from "../routines/LimitResetMarkers";
import { Agenda, UpNext } from "./AgendaList";
import { askToConfirm } from "@/components/ConfirmQuestions";

/** How far ahead the phone's agenda reads. */
const AGENDA_DAYS = 7;

/** The schedules (and scheduled calls) on a week or day grid, with today's list beside it; or, as `agenda`, the coming
 * days as a list. An automation opens the same panel as the list; a call keeps its own details. The page's header
 * holds the dates (`anchor`) and the span (`days`). */
export function AutomationsCalendar({ botFilter, department = "all", selectedAutomationId, onOpenAutomation, onOpenRoom, days, anchor, agenda = false, events = [], sentence, onNew }: {
  botFilter: string;
  department?: string;
  selectedAutomationId?: string | null;
  onOpenAutomation: (id: string) => void;
  onOpenRoom: (id: string) => void;
  days: 1 | 7;
  anchor: number;
  agenda?: boolean;
  /** The routines that run when something happens: listed under today's, since no grid can show them. */
  events?: Automation[];
  sentence: (automation: Automation) => string;
  onNew: () => void;
}) {
  const { state, dispatch } = useStore();
  const routinesOnly = window.ogb?.remoteClient?.active === true;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, []);
  const [calls, setCalls] = useState<CalendarCall[]>([]);
  const [quick, setQuick] = useState<EventSeed | null>(null);
  const [editor, setEditor] = useState<EventSeed | null>(null);
  const [selected, setSelected] = useState<CalendarEventItem | null>(null);
  const [error, setError] = useState("");
  const visibleBots = state.bots.filter((bot) => !bot.hidden);
  const routineBots = schedulableBots(visibleBots, useTeamPeople(), editor?.botIds[0]);
  const rangeStart = days === 7 ? startOfWeek(anchor) : startOfDay(anchor);
  const rangeEnd = addDays(rangeStart, days);
  useRoutineRunsFrom(rangeStart);
  const markers = resetMarkers(useEngineLimits(), rangeStart, rangeEnd);

  const loadCalls = useCallback(async () => {
    try { setCalls((await api("/api/calendar-calls")).calls ?? []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  }, []);
  useEffect(() => { if (!routinesOnly) void loadCalls(); }, [loadCalls, routinesOnly]);

  const items = useMemo<CalendarEventItem[]>(() => {
    const botIds = new Set(state.bots.map((bot) => bot.id));
    const routines = state.routines.filter((routine) => botIds.has(routine.botId));
    const needsYou = new Set(automationsFrom({ routines, webhooks: [], runs: state.routineRuns }).filter((automation) => automationStatus(automation).state === "needs-you").map((automation) => automation.id));
    const routineItems = projectedRoutineItems(routines, state.routineRuns.filter((run) => botIds.has(run.botId)), rangeStart, rangeEnd)
      .map((item) => ({ ...item, kind: "routine" as const, needsYou: Boolean(item.routine && !item.run && needsYou.has(item.routine.id)) }));
    const callItems = projectCalls(calls, rangeStart, rangeEnd).map((item) => ({ ...item, kind: "call" as const }));
    const botOf = (id: string | undefined) => state.bots.find((bot) => bot.id === id);
    return [...routineItems, ...callItems]
      .filter((item) => item.kind === "call"
        ? item.call.botIds.some((id) => botInDepartment(botOf(id), department))
        : botInDepartment(botOf(item.routine?.botId ?? item.run?.botId), department))
      .filter((item) => botFilter === "all" || (item.kind === "call" ? item.call.botIds.includes(botFilter) : (item.routine?.botId ?? item.run?.botId) === botFilter))
      .sort((left, right) => left.at - right.at);
  }, [state.routines, state.routineRuns, state.bots, calls, rangeStart, rangeEnd, botFilter, department]);

  // Today's list and the agenda read from today, wherever the grid has been paged to.
  const today = startOfDay(now);
  const ahead = useMemo(() => {
    const botIds = new Set(state.bots.map((bot) => bot.id));
    const routines = state.routines.filter((routine) => botIds.has(routine.botId));
    const needsYou = new Set(automationsFrom({ routines, webhooks: [], runs: state.routineRuns }).filter((automation) => automationStatus(automation).state === "needs-you").map((automation) => automation.id));
    const botOf = (id: string | undefined) => state.bots.find((bot) => bot.id === id);
    return projectedRoutineItems(routines, state.routineRuns.filter((run) => botIds.has(run.botId)), today, addDays(today, agenda ? AGENDA_DAYS : 1))
      .map((item) => ({ ...item, needsYou: Boolean(item.routine && !item.run && needsYou.has(item.routine.id)) }))
      // A line opens its routine's panel: the receipt of a routine since deleted has none to open.
      .filter((item) => Boolean(item.routine))
      .filter((item) => botInDepartment(botOf(item.routine?.botId ?? item.run?.botId), department))
      .filter((item) => botFilter === "all" || (item.routine?.botId ?? item.run?.botId) === botFilter);
  }, [state.routines, state.routineRuns, state.bots, today, agenda, botFilter, department]);

  const liveSelected = selected?.kind === "call"
    ? (() => { const call = calls.find((candidate) => candidate.id === selected.call.id); return call ? { ...selected, call } : null; })()
    : null;
  const openItem = (item: CalendarEventItem) => {
    if (item.kind === "call") { setSelected(item); return; }
    setSelected(null);
    const id = item.routine?.id ?? item.run?.routineId;
    if (id) onOpenAutomation(id);
  };
  const openRun = (run: RoutineRun) => onOpenAutomation(run.routineId);
  const selectedId = liveSelected?.id ?? items.find((item) => item.kind === "routine" && (item.routine?.id ?? item.run?.routineId) === selectedAutomationId)?.id;
  const upsertCall = (call: CalendarCall) => setCalls((current) => current.some((candidate) => candidate.id === call.id) ? current.map((candidate) => candidate.id === call.id ? call : candidate) : [call, ...current]);
  const moveEvent = async (dragged: { kind: EventKind; id: string; at: number }, nextAt: number) => {
    if (nextAt === dragged.at) return;
    try {
      if (dragged.kind === "routine") {
        const routine = state.routines.find((candidate) => candidate.id === dragged.id);
        if (!routine) return;
        if (routine.schedule.type === "cron") throw new Error(t("automations.calendar.cronMove"));
        if (routine.schedule.type !== "once" && !await askToConfirm(t("automations.calendar.moveSeries"))) return;
        const response = await api(`/api/routines/${routine.id}`, { method: "PATCH", body: JSON.stringify({ schedule: scheduleAt(routine.schedule, dragged.at, nextAt) }) });
        dispatch({ type: "routinePatched", routine: response.routine });
      } else {
        const call = calls.find((candidate) => candidate.id === dragged.id);
        if (!call) return;
        if (call.schedule.type === "daily" && !await askToConfirm(t("automations.calendar.moveSeries"))) return;
        const response = await api(`/api/calendar-calls/${call.id}`, { method: "PATCH", body: JSON.stringify({ schedule: scheduleAt(call.schedule, dragged.at, nextAt) }) });
        upsertCall(response.call);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  /** A bot dropped on a reset opens the quick composer for a limit-reset automation; an automation dropped there runs
   * at that reset instead of its time. */
  const dropOnReset = async (drop: ResetDrop, marker: ResetMarker) => {
    if ("botId" in drop) {
      setSelected(null);
      setQuick({ kind: "routine", at: marker.at, durationMinutes: 30, botIds: [drop.botId], limitReset: { engine: marker.engine } });
      return;
    }
    if (drop.event.kind !== "routine") return setError(t("limits.callNotOnReset"));
    try {
      const response = await api(`/api/routines/${drop.event.id}`, { method: "PATCH", body: JSON.stringify({ schedule: { type: "limit_reset", engine: marker.engine, repeat: "once" } }) });
      dispatch({ type: "routinePatched", routine: response.routine });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const resizeEvent = async (item: CalendarEventItem, durationMinutes: number) => {
    try {
      if (item.kind === "routine" && item.routine) {
        const response = await api(`/api/routines/${item.routine.id}`, { method: "PATCH", body: JSON.stringify({ durationMinutes }) });
        dispatch({ type: "routinePatched", routine: response.routine });
      } else if (item.kind === "call") {
        const response = await api(`/api/calendar-calls/${item.call.id}`, { method: "PATCH", body: JSON.stringify({ durationMinutes }) });
        upsertCall(response.call);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const editSelected = () => {
    if (!liveSelected) return;
    setEditor({ kind: "call", at: liveSelected.at, durationMinutes: liveSelected.call.durationMinutes, botIds: liveSelected.call.botIds, call: liveSelected.call });
    setSelected(null);
  };

  return (
    <div className="@container/routines relative flex min-h-0 flex-1 flex-col">
      {error && <button type="button" onClick={() => setError("")} className="w-full border-b border-hairline/30 px-4 py-2 text-left text-[12px] text-danger">{error}</button>}
      <div className="relative flex min-h-0 flex-1">
        {agenda ? <Agenda days={agendaDays(ahead, today, AGENDA_DAYS, now)} bots={state.bots} now={now} onOpen={onOpenAutomation} onNew={onNew} calls={projectCalls(calls, today, addDays(today, AGENDA_DAYS)).length} /> : <CalendarGrid anchor={rangeStart} days={days} items={items} bots={state.bots} groups={state.groups} selectedId={selectedId}
          onOpen={openItem}
          onCreate={(seed) => { setSelected(null); setQuick(seed); }}
          onMove={(item, at) => void moveEvent(item, at)} onResize={(item, duration) => void resizeEvent(item, duration)}
          markers={markers} onDropOnReset={(drop, marker) => void dropOnReset(drop, marker)} />}
        {!agenda && !liveSelected && !selectedAutomationId && (
          <div className="hidden shrink-0 @min-[900px]/routines:block">
            <UpNext today={agendaLines(ahead)} events={events} bots={state.bots} now={now} sentence={sentence} onOpen={onOpenAutomation} />
          </div>
        )}
        {liveSelected && (
          <div className="absolute inset-y-0 right-0 z-30 flex shadow-menu @min-[760px]/routines:static @min-[760px]/routines:shadow-none">
            <EventDetails key={`${liveSelected.kind}:${liveSelected.id}`} item={liveSelected} bots={state.bots} onClose={() => setSelected(null)} onEdit={editSelected} onOpenRun={openRun}
              onCallChanged={(id) => { if (id) setCalls((current) => current.filter((call) => call.id !== id)); else void loadCalls(); }} onOpenRoom={onOpenRoom} />
          </div>
        )}
      </div>
      {quick && <><div className="fixed inset-0 z-40 bg-black/25" onMouseDown={() => setQuick(null)} /><QuickComposer seed={quick} bots={routineBots} routinesOnly={routinesOnly} onClose={() => setQuick(null)} onMore={(seed) => { setQuick(null); setEditor(seed); }} onSavedRoutine={(routine) => dispatch({ type: "routinePatched", routine })} onSavedCall={upsertCall} /></>}
      {editor && <EventEditor seed={editor} bots={routineBots} routinesOnly={routinesOnly} onClose={() => setEditor(null)} onSavedCall={upsertCall} />}
    </div>
  );
}
