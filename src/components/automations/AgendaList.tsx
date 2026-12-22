// The calendar read as a list. On a desktop it is the "Up next" column beside the week: today, then the routines that
// run when something happens and so never sit on a clock. On a phone it is the Agenda: the coming days, one card a day.
import { Check, TriangleAlert, Zap } from "lucide-react";
import type { ReactNode } from "react";

import { BotAvatar } from "@/components/Avatar";
import type { AgendaDay, AgendaLine } from "@/lib/agenda";
import { capital, clock, type Automation } from "@/lib/automations";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { addDays, startOfDay } from "@/lib/routine-calendar";
import type { Bot } from "@/state/store";

const MINUTE = 60_000;

/** "in 20 min", "in 2 hr": how long until a time later today. */
export function inWhen(at: number, now: number): string {
  const minutes = Math.max(1, Math.round((at - now) / MINUTE));
  const format = new Intl.RelativeTimeFormat(activeLocale(), { numeric: "always", style: "short" });
  return minutes < 60 ? format.format(minutes, "minute") : format.format(Math.round(minutes / 60), "hour");
}

/** What a line says at its end: how its run went, that it waits on the person, or how soon it runs. */
export function lineStatus(line: AgendaLine, now: number): { kind: "done" | "running" | "needs-you" | "failed" | "soon" | "none"; text: string } {
  const status = line.run?.status;
  if (status === "completed") return { kind: "done", text: t("automations.status.done") };
  if (status === "running" || status === "queued") return { kind: "running", text: t("automations.runningNow") };
  if (status === "waiting" || (!line.run && line.needsYou)) return { kind: "needs-you", text: t("automations.status.needsYou") };
  if (line.run) return { kind: "failed", text: t("chat.automation.failed") };
  return line.at > now && line.at < addDays(startOfDay(now), 1) ? { kind: "soon", text: inWhen(line.at, now) } : { kind: "none", text: "" };
}

function Status({ line, now }: { line: AgendaLine; now: number }) {
  const status = lineStatus(line, now);
  if (status.kind === "none") return null;
  if (status.kind === "done") return <Check size={15} aria-label={status.text} className="shrink-0 text-ink-tertiary" />;
  if (status.kind === "needs-you") return <TriangleAlert size={15} aria-label={status.text} className="shrink-0 text-warning" />;
  return <span className={cn("shrink-0 text-[12px] leading-4", status.kind === "failed" ? "text-danger" : status.kind === "running" ? "text-success" : "text-ink-secondary")}>{status.text}</span>;
}

/** One routine at one time. `roomy`: the phone's card row, with the bot's name under the routine's. */
function Line({ line, bot, now, roomy = false, onOpen }: { line: AgendaLine; bot: Bot | undefined; now: number; roomy?: boolean; onOpen: (routineId: string) => void }) {
  return (
    <button type="button" data-agenda-line={line.routineId} onClick={() => onOpen(line.routineId)}
      className={cn("flex w-full items-center text-left outline-none transition-colors hover:bg-raised/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60 not-first:border-t not-first:border-hairline/50", roomy ? "min-h-14 gap-3 px-4 py-2.5" : "min-h-10 gap-2.5 px-3 py-2")}>
      <span className={cn("shrink-0 tabular-nums text-ink-secondary", roomy ? "w-[68px] text-[13px]" : "w-[58px] text-[12px]")}>{clock(line.at)}</span>
      {bot && <BotAvatar bot={bot} state="happy" size={roomy ? 28 : 20} animated={false} />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate font-medium text-ink", roomy ? "text-[15px] leading-5" : "text-[13px] leading-[18px]")}>{line.name}</span>
        {roomy && bot && <span className="truncate text-[13px] leading-[18px] text-ink-secondary">{bot.name}</span>}
      </span>
      {line.times > 1 && <span aria-label={t("calendar.times", { count: line.times })} className="shrink-0 text-[12px] tabular-nums text-ink-tertiary">×{line.times}</span>}
      <Status line={line} now={now} />
    </button>
  );
}

const CARD = "overflow-hidden rounded-xl border border-hairline/50 bg-card";
const LABEL = "px-1 pb-1.5 text-[12px] leading-4 text-ink-secondary";

/** The day's name: "Today · Wednesday, December 2", "Thursday, Dec 3". */
export function dayLabel(day: number, now: number): string {
  const date = new Date(day);
  if (day === startOfDay(now)) return t("calendar.todayIs", { date: date.toLocaleDateString(activeLocale(), { weekday: "long", day: "numeric", month: "long" }) });
  return capital(date.toLocaleDateString(activeLocale(), { weekday: "long", day: "numeric", month: "short" }));
}

/** The desktop column beside the week. `events`: the routines that run when something happens. */
export function UpNext({ today, events, bots, now, sentence, onOpen, children }: {
  today: AgendaLine[];
  events: Automation[];
  bots: Bot[];
  now: number;
  sentence: (automation: Automation) => string;
  onOpen: (routineId: string) => void;
  children?: ReactNode;
}) {
  const botOf = (id: string) => bots.find((bot) => bot.id === id);
  return (
    <aside aria-label={t("calendar.upNext")} data-calendar-up-next className="flex h-full w-[300px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-hairline/40 bg-panel p-4">
      <h2 className="text-[14px] font-semibold leading-5 text-ink">{t("calendar.upNext")}</h2>
      <section aria-label={t("routines.today")}>
        <div className={LABEL}>{t("routines.today")}</div>
        {today.length === 0
          ? <p data-agenda-empty className="rounded-xl border border-dashed border-hairline/60 px-3 py-4 text-center text-[13px] leading-[18px] text-ink-secondary">{t("calendar.nothingToday")}</p>
          : <div className={CARD}>{today.map((line) => <Line key={line.id} line={line} bot={botOf(line.botId)} now={now} onOpen={onOpen} />)}</div>}
      </section>
      {events.length > 0 && (
        <section aria-label={t("calendar.notOnAClock")}>
          <div className={LABEL}>{t("calendar.notOnAClock")}</div>
          <div className={CARD}>
            {events.map((automation) => (
              <button key={automation.id} type="button" data-agenda-event={automation.id} onClick={() => onOpen(automation.id)}
                className="flex min-h-10 w-full items-start gap-2.5 px-3 py-2 text-left outline-none transition-colors hover:bg-raised/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60 not-first:border-t not-first:border-hairline/50">
                <Zap size={15} aria-hidden="true" className={cn("mt-px shrink-0", automation.enabled ? "text-ink-secondary" : "text-ink-tertiary")} />
                <span className={cn("min-w-0 flex-1 text-[13px] leading-[18px]", automation.enabled ? "text-ink" : "text-ink-secondary")}>{automation.name.trim() || sentence(automation)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {children}
      <p className="px-1 text-[12px] leading-[17px] text-ink-tertiary">{t("calendar.hint")}</p>
    </aside>
  );
}

/** The phone's list of the coming days. */
export function Agenda({ days, bots, now, onOpen, onNew, calls = 0 }: { days: AgendaDay[]; bots: Bot[]; now: number; onOpen: (routineId: string) => void; onNew: () => void; calls?: number }) {
  const botOf = (id: string) => bots.find((bot) => bot.id === id);
  const empty = days.every((entry) => entry.lines.length === 0);
  return (
    <div data-calendar-agenda className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-3">
      {empty ? (
        <div data-agenda-empty className="mx-auto flex max-w-[18rem] flex-col items-center px-4 py-14 text-center">
          <p className="text-[15px] font-medium text-ink">{calls > 0 ? t("calendar.onlyCallsThisWeek") : t("calendar.nothingThisWeek")}</p>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{t("calendar.hintPhone")}</p>
          <button type="button" onClick={onNew} className="mt-5 rounded-xl bg-accent px-4 py-2.5 text-[14px] font-medium text-accent-ink hover:brightness-110">{t("calendar.newRoutine")}</button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {days.filter((entry) => entry.lines.length > 0).map((entry) => (
            <section key={entry.day} aria-label={dayLabel(entry.day, now)}>
              <div className={LABEL}>{dayLabel(entry.day, now)}</div>
              <div className={CARD}>{entry.lines.map((line) => <Line key={line.id} line={line} bot={botOf(line.botId)} now={now} roomy onOpen={onOpen} />)}</div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
