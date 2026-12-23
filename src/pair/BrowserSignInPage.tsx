import { useState } from "react";

import { newAttemptId, signInWithBrowserGrant } from "../lib/session";
import { t } from "../lib/i18n";

/** Nothing is redeemed until the person continues, so a sent link never signs this browser in unseen; the credential is never shown. */
export function BrowserSignInPage({ credential, owner, team }: { credential: string; owner: string; team?: string }) {
  const [attemptId] = useState(() => newAttemptId());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function continueSignIn() {
    setBusy(true);
    setError(null);
    const result = await signInWithBrowserGrant(credential, attemptId);
    if (result.ok) {
      location.replace("/");
      return;
    }
    setBusy(false);
    setError(result.error);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-app px-6 text-ink">
      <div className="w-full max-w-[420px]">
        <h1 className="text-[22px] font-semibold leading-7">{team ? t("pair.browser.teamTitle", { team, owner }) : t("pair.browser.title", { owner })}</h1>
        <p className="mt-1.5 text-[14px] text-ink-secondary">{t("pair.browser.notYou")}</p>
        {error ? <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p> : null}
        <button type="button" onClick={() => void continueSignIn()} disabled={busy}
          className="ui-button ui-button-primary ui-button-lg mt-5 w-full">
          {t(busy ? "pair.signingIn" : "pair.continue")}
        </button>
      </div>
    </main>
  );
}
