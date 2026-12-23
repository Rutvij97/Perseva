import type { AppConfig } from "./config.ts";

export const DEFAULT_THREAD_EVENT_LOG_RETENTION_DAYS = 7;
/** Stored when retention is switched off: a number every version of the file's schema accepts. */
export const KEEP_THREAD_EVENT_LOGS_DAYS = 3650;

/** Days a closed or archived thread's event logs survive; null keeps them forever. */
export function threadEventLogRetentionDays(cfg: AppConfig): number | null {
  const days = cfg.threads?.eventLogRetentionDays ?? DEFAULT_THREAD_EVENT_LOG_RETENTION_DAYS;
  return days >= KEEP_THREAD_EVENT_LOGS_DAYS ? null : days;
}
