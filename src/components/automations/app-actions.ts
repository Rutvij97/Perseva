// The automation actions with app events added: pause, run now and delete reach /api/app-triggers for kind "app".
import { useRef, useState } from "react";

import { appTriggerApi } from "@/lib/app-triggers";
import type { Automation } from "@/lib/automations";
import { useAutomationActions } from "./actions";
import { askToConfirm } from "@/components/ConfirmQuestions";

export function useAllAutomationActions() {
  const base = useAutomationActions();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  // As in actions.ts: a second press in the same moment arrives before the button is drawn as busy.
  const inHand = useRef(false);
  const attempt = async (key: string, work: () => Promise<unknown>): Promise<boolean> => {
    if (busy || base.busy || inHand.current) return false;
    inHand.current = true;
    setBusy(key);
    setError("");
    try { await work(); return true; }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); return false; }
    finally { inHand.current = false; setBusy(null); }
  };
  return {
    ...base,
    busy: busy ?? base.busy,
    error: error || base.error,
    setError: (message: string) => { setError(message); base.setError(message); },
    toggle: (automation: Automation) => automation.kind === "app"
      ? void attempt(`toggle:${automation.id}`, () => appTriggerApi.update(automation.id, { enabled: !automation.enabled }))
      : base.toggle(automation),
    runNow: (automation: Automation) => automation.kind === "app"
      ? attempt(`run:${automation.id}`, () => appTriggerApi.test(automation.id))
      : base.runNow(automation),
    remove: async (automation: Automation, question: string): Promise<boolean> => {
      if (automation.kind !== "app") return base.remove(automation, question);
      if (!await askToConfirm(question, { danger: true })) return false;
      return attempt(`delete:${automation.id}`, () => appTriggerApi.remove(automation.id));
    },
  };
}
