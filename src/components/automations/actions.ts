// What a person can do to an automation, the same from the page, its panel and the chat card.
import { useRef, useState } from "react";

import type { Automation } from "@/lib/automations";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import type { RoutineRun } from "@/lib/routines";
import { useShowThreads } from "@/lib/thread-preferences";
import { loadWebhookCredentials, removeWebhookCredential, saveWebhookCredential, webhookCredentialStore } from "@/lib/webhook-credentials";
import type { WebhookCredential } from "@/lib/webhooks";
import { api, openBotThread, useStore } from "@/state/store";
import { askToConfirm } from "@/components/ConfirmQuestions";

export function useAutomationActions() {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  /** What the error is about, e.g. "toggle:<id>", so it shows beside the thing that was clicked. */
  const [errorFor, setErrorFor] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  /** Whether the work was done: false when something else is in hand, or when it failed and the error is showing. */
  // Two presses in one moment (a double-click) both arrive before the page has drawn the button as busy, so what is
  // in hand is also kept where the second press can see it at once: a routine is never started twice by one gesture.
  const inHand = useRef(false);
  const attempt = async (key: string, work: () => Promise<unknown>): Promise<boolean> => {
    if (busy || inHand.current) return false;
    inHand.current = true;
    setBusy(key);
    setError("");
    setErrorFor(null);
    try { await work(); return true; }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); setErrorFor(key); return false; }
    finally { inHand.current = false; setBusy(null); }
  };

  const toggle = (automation: Automation) => attempt(`toggle:${automation.id}`, async () => {
    if (automation.kind === "schedule") {
      const response = await api(`/api/routines/${automation.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !automation.enabled }) });
      dispatch({ type: "routinePatched", routine: response.routine });
      return;
    }
    const response = await api(`/api/webhooks/${automation.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !automation.enabled, verificationPending: false }) });
    dispatch({ type: "webhookPatched", webhook: response.webhook });
  });

  const runNow = (automation: Automation) => attempt(`run:${automation.id}`, () => automation.kind === "schedule"
    ? new Promise<void>((resolve, reject) => dispatch({ type: "runRoutine", routineId: automation.id, onStarted: () => resolve(), onError: reject }))
    : api(`/api/webhooks/${automation.id}/test`, { method: "POST", body: JSON.stringify({ event: "perseva.test", message: "A test run from Automations" }) }));

  /** Asks once (a person deleting their own automation), then deletes it. */
  const remove = async (automation: Automation, question: string): Promise<boolean> => {
    if (!await askToConfirm(question, { danger: true })) return false;
    if (automation.kind === "schedule") {
      dispatch({ type: "deleteRoutine", routineId: automation.id });
      return true;
    }
    return attempt(`delete:${automation.id}`, async () => {
      await api(`/api/webhooks/${automation.id}`, { method: "DELETE" });
      dispatch({ type: "webhookDeleted", webhookId: automation.id });
      removeWebhookCredential(webhookCredentialStore(), automation.id);
    });
  };

  /** The address another app sends to, as the server keeps it: the owning bot may already have given it to an app, so
   * copying never replaces it. Only one from before addresses were kept, and not copied here before, gets a new one. */
  const copyAddress = (webhookId: string, replace = false) => attempt(`copy:${webhookId}`, async () => {
    let credential: WebhookCredential | undefined;
    if (!replace) {
      // A refusal means this session may not have the address: one this browser kept from an earlier sign-in goes, unread.
      let refused = false;
      credential = await api(`/api/webhooks/${webhookId}/address`).then((response) => response.credential as WebhookCredential,
        (error) => { refused = [401, 403].includes((error as { status?: number } | null)?.status ?? 0); return undefined; });
      if (refused) { removeWebhookCredential(webhookCredentialStore(), webhookId); throw new Error(t("automations.address.copyAddressFailed")); }
      credential ??= loadWebhookCredentials(webhookCredentialStore())[webhookId];
      if (credential) saveWebhookCredential(webhookCredentialStore(), webhookId, credential);
    }
    if (!credential) {
      const response = await api(`/api/webhooks/${webhookId}/rotate`, { method: "POST" });
      credential = response.credential as WebhookCredential;
      dispatch({ type: "webhookPatched", webhook: response.webhook });
      saveWebhookCredential(webhookCredentialStore(), webhookId, credential);
    }
    if (await copyText(credential.url) !== "copied") throw new Error(t("automations.address.copyAddressFailed"));
    setCopied(webhookId);
    setTimeout(() => setCopied((current) => (current === webhookId ? null : current)), 1_800);
  });

  const openRun = (automation: Automation, run: RoutineRun | undefined) => {
    const bot = state.bots.find((candidate) => candidate.id === automation.botId);
    if (bot && run?.threadId) openBotThread(dispatch, bot, run.threadId, showThreads);
  };

  /** Stops a run that waits on the person, for when the question it waits on was settled somewhere else. */
  const cancelRun = (automation: Automation, run: RoutineRun) => attempt(`cancel:${automation.id}`, async () => {
    const response = await api(`/api/routine-runs/${run.id}/cancel`, { method: "POST" });
    if (response.run) dispatch({ type: "routineRunPatched", run: response.run });
  });

  return { busy, error, errorFor, setError, copied, toggle, runNow, remove, copyAddress, openRun, cancelRun };
}
