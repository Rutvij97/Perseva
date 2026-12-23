import { useState, type Dispatch } from "react";

import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import type { Action } from "@/state/store";

/** Under the person's message that a working bot has not read yet: when it will be read, and a way to have it read now. */
export function BehindStepNote({ botId, threadId, botName, dispatch }: { botId: string; threadId: string; botName: string; dispatch: Dispatch<Action> }) {
  const [stopping, setStopping] = useState(false);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]" role="status" data-behind-step>
      <span className="opacity-80">{t("chat.behindStep.note")}</span>
      <button
        type="button"
        disabled={stopping}
        title={t("chat.behindStep.actHint", { name: botName })}
        onClick={() => {
          setStopping(true);
          void api(`/api/bots/${botId}/send-now`, { method: "POST", body: JSON.stringify({ threadId }) })
            .catch((cause) => dispatch({ type: "error", message: cause instanceof Error ? cause.message : String(cause) }))
            .finally(() => setStopping(false));
        }}
        className="rounded-md font-medium underline underline-offset-2 outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-wait disabled:opacity-50"
      >
        {t(stopping ? "chat.behindStep.acting" : "chat.behindStep.act")}
      </button>
    </div>
  );
}
