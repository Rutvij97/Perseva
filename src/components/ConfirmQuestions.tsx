import { useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { ConfirmDialog } from "./ConfirmDialog";

interface Question {
  title: string;
  body: string;
  danger: boolean;
  label?: string;
  answer: (yes: boolean) => void;
}

let show: ((question: Question) => void) | null = null;

/** Asks a yes-or-no question in the app's own dialog. The first sentence is its title, the rest its text. Where no
 * ConfirmQuestions is mounted, the system's box asks. */
export function askToConfirm(message: string, { danger = false, label }: { danger?: boolean; label?: string } = {}): Promise<boolean> {
  const present = show;
  if (!present) return Promise.resolve(window.ogb?.confirm ? window.ogb.confirm(message) : window.confirm(message));
  const [, title = message, body = ""] = /^(.*?[?？])\s+(.+)$/s.exec(message) ?? [];
  return new Promise((answer) => present({ title, body, danger, label, answer }));
}

export function ConfirmQuestions() {
  const [question, setQuestion] = useState<Question | null>(null);
  useEffect(() => {
    show = (next) => setQuestion((current) => { current?.answer(false); return next; });
    return () => { show = null; };
  }, []);
  const settle = (yes: boolean) => { question?.answer(yes); setQuestion(null); };
  return (
    <ConfirmDialog
      open={question !== null}
      layer="z-70"
      title={question?.title ?? ""}
      body={question?.body ?? ""}
      tone={question?.danger ? "danger" : "neutral"}
      confirmLabel={question?.label ?? (question?.danger ? t("common.delete") : t("common.ok"))}
      onCancel={() => settle(false)}
      onConfirm={() => settle(true)}
    />
  );
}
