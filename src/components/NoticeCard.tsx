import { useEffect, type ComponentType, type ReactNode } from "react";
import { X } from "lucide-react";
import { t } from "@/lib/i18n";
import { InNoticeStack } from "./NoticeStack";

export function NoticeCard({ titleId, icon: Icon, title, onDismiss, dismissLabel = t("notice.dismiss"), notice, children }: {
  titleId: string; icon: ComponentType<{ size?: number; className?: string }>; title: string; onDismiss: () => void;
  dismissLabel?: string;
  notice?: string;
  children: ReactNode;
}) {
  return <InNoticeStack><aside aria-labelledby={titleId} data-notice={notice} onKeyDown={event => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onDismiss(); }
  }} className="ui-notice max-h-[calc(100dvh-32px)] overflow-y-auto">
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <Icon size={16} className="mt-0.5 shrink-0 text-ink-secondary" aria-hidden="true" />
        <h2 id={titleId} className="text-[14px] font-semibold">{title}</h2>
      </div>
      <button type="button" onClick={onDismiss} aria-label={dismissLabel} className="ui-icon-button ui-icon-button-md"><X size={16} /></button>
    </div>
    {children}
    <p role="status" className="sr-only">{title}</p>
  </aside></InNoticeStack>;
}

export const PRIMARY_BUTTON = "ui-button ui-button-primary";

export function NotNowButton({ onClick, label = t("notice.notNow") }: { onClick: () => void; label?: string }) {
  return <button type="button" className="ui-button ui-button-quiet" onClick={onClick}>{label}</button>;
}

export function NoticeToast({ text, onDone }: { text: string; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 5_000);
    return () => clearTimeout(timer);
  }, [text]);
  return <InNoticeStack><p role="status" data-notice-toast className="ui-notice">{text}</p></InNoticeStack>;
}
