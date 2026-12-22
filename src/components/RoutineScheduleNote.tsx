import { t } from "@/lib/i18n";
import { localDesktopPage } from "./onboarding/WelcomeGate";

export function RoutineScheduleNote() {
  const place = localDesktopPage() && window.ogb?.remoteClient?.active !== true ? "local" : "server";
  return <p data-routine-schedule-note={place} className="text-[11px] leading-relaxed text-ink-secondary">
    {t(place === "server" ? "routines.scheduleNote.server" : "routines.scheduleNote.local")}
  </p>;
}
