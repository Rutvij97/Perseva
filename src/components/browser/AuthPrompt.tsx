import { LockKeyhole } from "lucide-react";
import type { FormEvent } from "react";
import { t } from "@/lib/i18n";

/**
 * A site's HTTP sign-in (basic or digest), which a page cannot draw itself. Security: the password goes only to that
 * site's challenge; the fields are uncontrolled and cleared once sent, so it is never kept in state.
 */
export function AuthPrompt({ origin, realm, onAnswer }: {
  origin: string;
  realm: string;
  onAnswer: (answer: { username: string; password: string } | null) => void;
}) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const username = form.elements.namedItem("username") as HTMLInputElement;
    const password = form.elements.namedItem("password") as HTMLInputElement;
    onAnswer({ username: username.value, password: password.value });
    username.value = "";
    password.value = "";
  };
  return (
    <form role="dialog" aria-label={t("browser.auth.label")} onSubmit={submit} className="absolute inset-x-3 top-3 z-20 mx-auto flex max-w-sm flex-col gap-2.5 rounded-xl border border-hairline/60 bg-menu p-4 text-ink shadow-menu">
      <div className="flex items-center gap-2 text-[13px] font-medium"><LockKeyhole size={14} aria-hidden="true" />{t("browser.auth.signIn")}</div>
      <p className="break-words text-[12px] text-ink-secondary">{realm ? t("browser.auth.asks", { origin, realm }) : origin}</p>
      <input name="username" aria-label={t("browser.auth.username")} autoComplete="off" spellCheck={false} maxLength={1024} placeholder={t("browser.auth.username")} className="ui-field w-auto" />
      <input name="password" type="password" aria-label={t("logins.password")} autoComplete="new-password" maxLength={1024} placeholder={t("logins.password")} className="ui-field w-auto" />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => onAnswer(null)} className="ui-button ui-button-quiet ui-button-md">{t("common.cancel")}</button>
        <button type="submit" className="ui-button ui-button-primary ui-button-md">{t("browser.auth.signIn")}</button>
      </div>
    </form>
  );
}
