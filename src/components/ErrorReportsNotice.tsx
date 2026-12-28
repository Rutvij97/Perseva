import { useEffect, useState } from "react";
import { LifeBuoy } from "lucide-react";

import { errorReportsApi, type ErrorReportsView } from "@/lib/harness";
import { t } from "@/lib/i18n";
import { NoticeCard, NotNowButton, PRIMARY_BUTTON } from "./NoticeCard";

/** Once, to the owner of an install that sends error reports and has not been told: what is sent, and the choice. */
export function ErrorReportsNotice({ hold }: { hold: boolean }) {
  const [view, setView] = useState<ErrorReportsView | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    void errorReportsApi.read().then((read) => { if (live) setView(read); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (hold || !view || view.chose || !view.sending || !view.hasReceiver) return null;
  // One choice at a time: a second press while the first saves would land last and undo it.
  const choose = (sending: boolean) => {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    void errorReportsApi.setSending(sending).then(setView, () => setFailed(true)).finally(() => setSaving(false));
  };
  return (
    <NoticeCard titleId="error-reports-notice-title" notice="error-reports" icon={LifeBuoy} title={t("errorReportsNotice.title")} onDismiss={() => choose(true)}>
      <p className="mb-3 mt-1 text-[13px] text-ink-secondary">{t("errorReportsNotice.body")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={PRIMARY_BUTTON} disabled={saving} onClick={() => choose(true)}>{t("errorReportsNotice.keep")}</button>
        <NotNowButton onClick={() => choose(false)} label={t("errorReportsNotice.off")} />
      </div>
      {failed && <p role="alert" className="mt-2 text-[12px] text-danger">{t("errorReportsNotice.failed")}</p>}
    </NoticeCard>
  );
}
