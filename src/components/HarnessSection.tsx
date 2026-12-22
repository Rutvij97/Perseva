// Copyright (c) 2026 the Perseva authors.
// Settings → Harness: every default of the core harness in one place. Three are the owner's to set; the rest are the
// same for every bot and are shown so that nothing a bot does by itself comes as a surprise.
import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";

import { cn } from "@/lib/cn";
import { intlLocale, t } from "@/lib/i18n";
import { errorReportsApi, harnessApi, type ErrorReportsView, type HarnessChange, type HarnessSettings } from "@/lib/harness";
import type { LocaleKey } from "@/locales";
import { Card } from "./SettingsPrimitives";

const LEARNING = ["auto", "propose", "off"] as const;

const numberField = "w-36 min-w-0 rounded-lg border border-hairline/40 bg-inset px-3 py-2 text-right text-[13px] tabular-nums text-ink placeholder:text-ink-secondary focus:outline-none";
const amount = (value: number) => new Intl.NumberFormat(intlLocale()).format(value);

/** One number the owner sets. It is saved when the field is left, and put back as it was when what was typed is not a number in range. */
function NumberRow({ name, title, hint, value, fallback, min, max, onSave }: {
  name: string; title: string; hint: string; value: number; fallback: number; min: number; max: number; onSave(value: number): void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const leave = () => {
    const typed = Number(text);
    if (text.trim() === "" || !Number.isInteger(typed) || typed < min || typed > max || typed === value) return setText(String(value));
    onSave(typed);
  };
  return (
    <div data-harness-row={name} className="flex items-start justify-between gap-4 max-sm:flex-col max-sm:gap-2">
      <div className="min-w-0">
        <div className="text-[13px] text-ink">{title}</div>
        <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{hint}</p>
        <p className="mt-0.5 text-[12px] text-ink-tertiary">{t("harness.default", { value: amount(fallback) })}</p>
      </div>
      <input name={name} inputMode="numeric" aria-label={title} value={text} onChange={(event) => setText(event.target.value.replace(/[^\d]/g, ""))} onBlur={leave}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} className={cn(numberField, "max-sm:w-full max-sm:text-left")} />
    </div>
  );
}

const FIXED: readonly LocaleKey[] = [
  "harness.fixed.goalTurns", "harness.fixed.noProgress", "harness.fixed.restart", "harness.fixed.messages",
  "harness.fixed.promise", "harness.fixed.soul", "harness.fixed.clients",
];

/** What went wrong on this computer, and the owner's choice about sending it on. */
function ErrorReportsCard() {
  const [view, setView] = useState<ErrorReportsView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const run = useCallback(async (work: () => Promise<ErrorReportsView>) => {
    try { setView(await work()); setFailed(null); } catch (cause) { setFailed(cause instanceof Error ? cause.message : String(cause)); }
  }, []);
  // A server from before this card has no list to give: then there is no card, not an error on the page.
  useEffect(() => { errorReportsApi.read().then(setView, () => undefined); }, []);
  if (!view) return null;
  const when = (at: number) => new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeStyle: "short" }).format(at);
  return (
    <Card title={t("harness.errors.title")} subtitle={t("harness.errors.subtitle")}>
      <div data-harness-errors className="flex flex-col gap-3">
        {failed && <p role="alert" className="text-[13px] text-danger">{t("harness.error", { message: failed })}</p>}
        {view && (
          <>
            <label className="flex items-start justify-between gap-4">
              <span className="min-w-0">
                <span className="block text-[13px] text-ink">{t("harness.errors.send")}</span>
                <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-secondary">{t(view.hasReceiver ? "harness.errors.sendHint" : "harness.errors.noReceiver")}</span>
                {view.hasReceiver && <span className="mt-1 block text-[12px] leading-relaxed text-ink-secondary">{t("harness.errors.botReports")}</span>}
              </span>
              <input type="checkbox" name="sendErrorReports" checked={view.sending} onChange={(event) => void run(() => errorReportsApi.setSending(event.target.checked))} className="mt-1 size-4 shrink-0 cursor-pointer accent-[var(--color-accent)]" />
            </label>
            {view.reports.length === 0 ? (
              <p data-harness-errors-empty className="text-[13px] text-ink-secondary">{t("harness.errors.none")}</p>
            ) : (
              <>
                <ul className="flex flex-col gap-2">
                  {view.reports.slice(0, 20).map((report) => (
                    <li key={report.id} data-harness-error-row={report.id} className="rounded-lg border border-hairline/40 bg-inset px-3 py-2">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate text-[13px] text-ink">{report.name}: {report.message}</span>
                        <span className="shrink-0 text-[12px] tabular-nums text-ink-secondary">{t("harness.errors.times", { count: amount(report.count) })}</span>
                      </div>
                      <div className="mt-0.5 text-[12px] text-ink-tertiary">{t("harness.errors.where", { place: report.place, when: when(report.lastAt), version: report.version })}</div>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => void run(errorReportsApi.clear)} className="w-fit cursor-pointer rounded-md px-2 py-1 text-[12px] text-ink-secondary hover:bg-control hover:text-ink">{t("harness.errors.clear")}</button>
              </>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

export function HarnessSection() {
  const [settings, setSettings] = useState<HarnessSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSettings(await harnessApi.read());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  /** Saves one change and shows what the server now holds; a refusal is said, and the page reads again: the server is what is true. */
  const save = useCallback(async (change: HarnessChange) => {
    setFailed(null);
    try {
      setSettings(await harnessApi.save(change));
    } catch (cause) {
      setFailed(t("harness.saveFailed", { message: cause instanceof Error ? cause.message : String(cause) }));
      await load();
    }
  }, [load]);

  return (
    <div data-harness-section className="flex flex-col gap-4">
      <Card subtitle={t("harness.subtitle")}>
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-end">
            <button type="button" onClick={() => void load()} disabled={loading} aria-label={t("activity.refresh")} title={t("activity.refresh")}
              className="cursor-pointer rounded-md px-2 py-1 text-[12px] text-ink-secondary hover:bg-control hover:text-ink disabled:cursor-default disabled:opacity-50 max-sm:p-2.5">
              {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            </button>
          </div>
          {error && <p role="alert" data-harness-error className="text-[13px] text-danger">{t("harness.error", { message: error })}</p>}
          {failed && <p role="alert" data-harness-failed className="text-[13px] text-danger">{failed}</p>}
          {settings && (
            <>
              <NumberRow name="workUnitsPerDay" title={t("harness.work.title")} hint={t("harness.work.hint")} value={settings.workUnitsPerDay} fallback={settings.defaults.workUnitsPerDay}
                min={0} max={1e12} onSave={(value) => void save({ workUnitsPerDay: value })} />
              <p data-harness-used="work" className="-mt-2 text-[12px] text-ink-secondary">{t("harness.usedToday", { used: amount(settings.usedToday.work), limit: amount(settings.workUnitsPerDay) })}</p>
              <NumberRow name="backgroundUnitsPerDay" title={t("harness.background.title")} hint={t("harness.background.hint")} value={settings.backgroundUnitsPerDay}
                fallback={settings.defaults.backgroundUnitsPerDay} min={0} max={1e12} onSave={(value) => void save({ backgroundUnitsPerDay: value })} />
              <p data-harness-used="background" className="-mt-2 text-[12px] text-ink-secondary">{t("harness.usedToday", { used: amount(settings.usedToday.background), limit: amount(settings.backgroundUnitsPerDay) })}</p>
              <NumberRow name="questionWaitMinutes" title={t("harness.wait.title")} hint={t("harness.wait.hint")} value={settings.questionWaitMinutes} fallback={settings.defaults.questionWaitMinutes}
                min={1} max={1440} onSave={(value) => void save({ questionWaitMinutes: value })} />
              <div data-harness-learning className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 max-sm:basis-full">
                  <div className="text-[13px] text-ink">{t("harness.learning.title")}</div>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{t("harness.learning.hint")}</p>
                  <p className="mt-0.5 text-[12px] text-ink-tertiary">{t(`harness.learning.${settings.learning}.hint`)}</p>
                </div>
                <div className="inline-flex h-7 shrink-0 rounded-full bg-ink/[0.06] p-0.5 max-sm:w-full" role="radiogroup" aria-label={t("harness.learning.title")}>
                  {LEARNING.map((mode) => (
                    <button key={mode} type="button" role="radio" aria-checked={settings.learning === mode} onClick={() => { if (settings.learning !== mode) void save({ learning: mode }); }}
                      className={cn("h-6 rounded-full px-2.5 text-[13px] transition-colors max-sm:flex-1", settings.learning === mode ? "bg-ink/[0.12] text-ink" : "text-ink-secondary hover:text-ink")}>
                      {t(`harness.learning.${mode}`)}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </Card>
      {settings && (
        <Card title={t("harness.fixed.title")}>
          <ul data-harness-fixed className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-relaxed text-ink-secondary">
            {FIXED.map((key) => (
              <li key={key}>{t(key, { turns: settings.fixed.goalTurns, hours: settings.fixed.goalHours, idle: settings.fixed.noProgressTurns })}</li>
            ))}
          </ul>
        </Card>
      )}
      <ErrorReportsCard />
    </div>
  );
}
