import { routineLineText } from "@/lib/activity-text";
import {
  CheckCircle2,
  Circle,
  CircleAlert,
  CircleDot,
  Hand,
  Loader2,
  Square,
  XCircle,
} from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { type Message } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import type { GoalRunList, GroupGoalRunCardData } from "../../shared/group-goal-run";
import type { LocaleKey } from "@/locales";

const DETAIL_LIMIT = 280;

const COPY = {
  working: { label: "routines.goal.working", tone: "text-accent", border: "border-accent/30" },
  completed: { label: "routines.goal.completed", tone: "text-success", border: "border-success/30" },
  "needs-input": { label: "routines.goal.needs-input", tone: "text-warning", border: "border-warning/35" },
  blocked: { label: "routines.goal.blocked", tone: "text-warning", border: "border-warning/35" },
  "limit-reached": { label: "routines.goal.limit-reached", tone: "text-warning", border: "border-warning/35" },
  paused: { label: "routines.goal.paused", tone: "text-warning", border: "border-warning/35" },
  stopped: { label: "routines.goal.stopped", tone: "text-ink-secondary", border: "border-hairline/45" },
  failed: { label: "routines.goal.failed", tone: "text-danger", border: "border-danger/35" },
} satisfies Record<
  GroupGoalRunCardData["status"],
  { label: LocaleKey; tone: string; border: string }
>;

function compact(value: string | undefined, limit: number): string {
  const clean = value?.replace(/\s+/g, " ").trim() ?? "";
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean;
}

function StatusIcon({ status }: { status: GroupGoalRunCardData["status"] }) {
  const className = "size-4 shrink-0";
  switch (status) {
    case "working":
      return <Loader2 aria-hidden="true" className={cn(className, "animate-spin text-accent")} />;
    case "completed":
      return <CheckCircle2 aria-hidden="true" className={cn(className, "text-success")} />;
    case "needs-input":
      return <Hand aria-hidden="true" className={cn(className, "text-warning")} />;
    case "blocked":
    case "limit-reached":
    case "paused":
      return <CircleAlert aria-hidden="true" className={cn(className, "text-warning")} />;
    case "stopped":
      return <Square aria-hidden="true" className={cn(className, "text-ink-secondary")} />;
    case "failed":
      return <XCircle aria-hidden="true" className={cn(className, "text-danger")} />;
  }
}

const ITEMS_SHOWN = 8;
export type GoalAction = "pause" | "resume" | "stop";

/** `live` is false on a goal that is not being worked on: nothing on it should look busy. */
function ItemRow({ item, live }: { item: GoalRunList["items"][number]; live: boolean }) {
  const icon = "mt-[3px] size-3.5 shrink-0";
  return (
    <li className="flex items-start gap-2 text-[13px] leading-relaxed">
      {item.status === "done" ? <CheckCircle2 aria-hidden="true" className={cn(icon, "text-success")} />
        : item.status === "doing" ? (live ? <Loader2 aria-hidden="true" className={cn(icon, "animate-spin text-accent")} /> : <CircleDot aria-hidden="true" className={cn(icon, "text-accent")} />)
        : item.status === "cancelled" ? <XCircle aria-hidden="true" className={cn(icon, "text-ink-tertiary")} />
        : <Circle aria-hidden="true" className={cn(icon, "text-ink-tertiary")} />}
      <span className={cn("min-w-0 break-words", item.status === "cancelled" ? "text-ink-tertiary line-through" : item.status === "done" ? "text-ink-secondary" : "text-ink")}>
        {item.text}
        {item.note && <span className="text-ink-tertiary"> — {item.note}</span>}
      </span>
    </li>
  );
}

/** The goal's task list, as the bot keeps it. Past eight items the rest fold away. */
function GoalList({ list, live }: { list: GoalRunList; live: boolean }) {
  const first = list.items.slice(0, ITEMS_SHOWN), rest = list.items.slice(ITEMS_SHOWN);
  return (
    <div className="mt-2.5 border-t border-hairline/40 pt-2.5">
      <p className="text-[12px] font-medium text-ink-secondary">{t("routines.goal.listProgress", { done: list.done, total: list.total })}</p>
      {list.doneWhen && <p className="mt-0.5 text-[12px] text-ink-tertiary">{t("routines.goal.doneWhen", { text: list.doneWhen })}</p>}
      {list.checked && <p className="mt-0.5 text-[12px] text-ink-tertiary">{t(`routines.goal.checked.${list.checked}`)}</p>}
      {first.length > 0 && <ul className="mt-1.5 space-y-1">{first.map((item) => <ItemRow key={item.id} item={item} live={live} />)}</ul>}
      {rest.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[12px] text-ink-secondary hover:text-ink">{t("routines.goal.showMore", { count: rest.length })}</summary>
          <ul className="mt-1 space-y-1">{rest.map((item) => <ItemRow key={item.id} item={item} live={live} />)}</ul>
        </details>
      )}
    </div>
  );
}

const ACTION_BUTTON = "shrink-0 rounded-lg border border-hairline/50 px-2.5 py-1 text-[12px] font-medium text-ink-secondary hover:bg-raised hover:text-ink";

/** `solo` is a one-on-one chat's run, where the bot works alone; `onStop` ends a working run from the card. */
export function GoalRunCard({ message, solo = false, onStop, onGoal }: { message: Message; solo?: boolean; onStop?: () => void; onGoal?: (action: GoalAction) => void }) {
  const run = message.goalRun;
  if (!run) {
    const fallback = compact(message.text, DETAIL_LIMIT);
    return fallback ? (
      <div className="w-fit max-w-[min(var(--chat-bubble-max),var(--chat-card-pct))] rounded-2xl bg-card px-4 py-2.5 text-[14px] leading-relaxed text-ink">
        {fallback}
      </div>
    ) : null;
  }

  const copy = COPY[run.status];
  const goal = compact(run.goal, 180);
  const detail = compact(routineLineText(run.detailCode, run.detail ?? "", run.detailParams), DETAIL_LIMIT);
  const turns = run.status === "working"
    ? t("routines.goal.turnOf", { turn: Math.min(run.turnCount + 1, run.maxTurns), max: run.maxTurns })
    : run.turnCount === 1 ? t("routines.goal.turnsOne") : t("routines.goal.turnsMany", { count: run.turnCount });

  return (
    <section
      aria-label={t("routines.goal.runLabel", { status: t(copy.label) })}
      className={cn("w-full max-w-[680px] rounded-2xl border bg-card px-3.5 py-3 shadow-sm", copy.border)}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-inset">
          <StatusIcon status={run.status} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="truncate text-[14px] font-semibold text-ink">{goal || t("routines.goal.groupGoal")}</h3>
            <span aria-live="polite" className={cn("text-[12px] font-medium", copy.tone)}>
              {t(copy.label)}
            </span>
          </div>
          {detail && <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-ink-secondary">{detail}</p>}
          <p className="mt-1 text-[12px] text-ink-tertiary">
            {solo ? `${run.coordinatorName} · ${turns}` : t("routines.goal.coordinating", { name: run.coordinatorName, turns })}
          </p>
        </div>
        {run.list && onGoal ? (
          <div className="flex shrink-0 gap-1.5">
            {run.list.can.pause && <button type="button" onClick={() => onGoal("pause")} className={ACTION_BUTTON}>{t("automations.pause")}</button>}
            {run.list.can.resume && <button type="button" onClick={() => onGoal("resume")} className={ACTION_BUTTON}>{t("automations.resume")}</button>}
            {run.list.can.stop && <button type="button" onClick={() => onGoal("stop")} className={ACTION_BUTTON}>{t("chat.stop")}</button>}
          </div>
        ) : onStop && !run.list && run.status === "working" && (
          <button type="button" onClick={onStop} className={ACTION_BUTTON}>
            {t("chat.stop")}
          </button>
        )}
      </div>
      {run.list && <GoalList list={run.list} live={run.status === "working"} />}
    </section>
  );
}

export function GoalRunRow({ botId, threadId, message }: { botId: string; threadId?: string; message: Message }) {
  const { dispatch } = useStoreRef();
  const list = message.goalRun?.list;
  const working = message.goalRun?.status === "working";
  const onGoal = list ? (action: GoalAction) => {
    // A refusal is said: a Stop that did nothing must not look like one that worked.
    void api(`/api/goals/${encodeURIComponent(list.goalId)}/${action}`, { method: "POST" }).then(() => {
      if (action === "stop" && working) dispatch({ type: "interrupt", botId, threadId });
    }).catch((error) => dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) }));
  } : undefined;
  return (
    <div className="flex justify-start">
      <GoalRunCard message={message} solo onStop={() => dispatch({ type: "interrupt", botId, threadId })} onGoal={onGoal} />
    </div>
  );
}
