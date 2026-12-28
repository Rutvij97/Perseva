import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { revealPhonePairing } from "@/lib/phone-pairing";
import { reachable, reachBridge, tailscaleProblemKey, type ReachBridge, type ReachState } from "@/lib/reach";
import { ServerPairingCard } from "./ServerPairingCard";
import { Card } from "./SettingsPrimitives";

const button = "ui-button ui-button-md";

function WayRow({ way, title, detail, line, on, disabled, blocked, onToggle, children }: {
  way: "wifi" | "tailscale"; title: string; detail: string; line: string | null; on: boolean; disabled: boolean; blocked: string | null;
  onToggle: () => void; children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 py-3" data-reach-way={way}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[13px] text-ink">{title}</div>
          <div className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{detail}</div>
          {on && line && <div data-reach-line className="mt-1 break-words text-[12px] leading-relaxed text-ink" aria-live="polite">{line}</div>}
        </div>
        <button type="button" className={button} disabled={disabled || (Boolean(blocked) && !on)} title={blocked ?? undefined} aria-pressed={on} onClick={onToggle}>
          {on ? t("devices.route.turnOff") : t("devices.route.turnOn")}
        </button>
      </div>
      {children}
    </div>
  );
}

/** The two switches and, once the server answers on the network, its pairing code. */
export function PhoneReachWays({ state, busy, error, simple, onWifi, onTailscale, onCheckTailscale }: {
  state: ReachState; busy: boolean; error: string | null; simple: boolean; onWifi: () => void; onTailscale: () => void; onCheckTailscale: () => void;
}) {
  const tailscaleProblem = tailscaleProblemKey(state);
  const tailscaleLine = state.tailscale.origin ? t(state.tailscale.https ? "devices.computers.https" : "devices.computers.http", { address: state.tailscale.origin }) : null;
  return (
    <>
      <p className="text-[13px] leading-relaxed text-ink-secondary">{t("reach.intro", { app: productName() })}</p>
      {state.blocked && <p role="status" className="text-[13px] leading-relaxed text-ink-secondary">{state.blocked}</p>}
      <section className="flex flex-col ui-card px-4" data-devices-block="routes">
        <WayRow way="wifi" title={t("devices.route.wifi")} detail={t("reach.wifi.detail")} on={state.wifi.on} disabled={busy} blocked={state.blocked}
          line={state.wifi.url ? t("reach.ready", { address: state.wifi.url }) : t("reach.wifi.waiting")} onToggle={onWifi} />
        <div className="border-t border-hairline/30">
          <WayRow way="tailscale" title="Tailscale" detail={t("reach.tailscale.detail", { app: productName() })} on={state.tailscale.on} disabled={busy} blocked={state.blocked}
            line={tailscaleLine} onToggle={onTailscale}>
            {tailscaleProblem && (
              <div className="flex items-center justify-between gap-4" data-reach-problem>
                <div role="status" className="text-[12px] leading-relaxed text-ink-secondary">{t(tailscaleProblem, { app: productName() })}</div>
                {state.tailscale.on && <button type="button" className={button} disabled={busy} onClick={onCheckTailscale}>{t("common.checkAgain")}</button>}
              </div>
            )}
          </WayRow>
        </div>
      </section>
      {error && <p role="alert" className="text-[13px] leading-relaxed text-danger">{error}</p>}
      {reachable(state)
        ? <ServerPairingCard simple={simple} reveal={false} />
        : <p data-reach-needs-way className="text-[13px] leading-relaxed text-ink-secondary">{t("reach.needsWay")}</p>}
    </>
  );
}

/** On the desktop app's own page: the ways a phone or another computer reaches this computer's server, and its pairing
 * code. The server pairs them itself, as it does on a server of your own. */
export function PhoneReachSection({ focusRequest = 0, simple = false }: { focusRequest?: number; simple?: boolean }) {
  const bridge = reachBridge();
  const [state, setState] = useState<ReachState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const revealed = useRef(0);
  const loaded = Boolean(state);

  const act = useCallback(async (run: (reach: ReachBridge) => Promise<ReachState>) => {
    if (!bridge) return;
    setBusy(true);
    setError(null);
    try {
      setState(await run(bridge));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }, [bridge]);

  useEffect(() => { void act((reach) => reach.state()); }, [act]);
  useEffect(() => {
    if (!focusRequest) revealed.current = 0;
    else if (revealed.current !== focusRequest && revealPhonePairing(root.current)) revealed.current = focusRequest;
  }, [focusRequest, loaded]);

  if (!bridge) return null;
  if (!state) {
    return (
      <Card title={t("devices.title")} subtitle={error ?? t("remote.checking")}>
        {!error && <Loader2 size={15} className="animate-spin text-ink-secondary" />}
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-4" ref={root} tabIndex={-1} data-phone-pairing="computer">
      <PhoneReachWays state={state} busy={busy} error={error} simple={simple}
        onWifi={() => void act((reach) => reach.setWifi(!state.wifi.on))}
        onTailscale={() => void act((reach) => reach.setTailscale(!state.tailscale.on))}
        onCheckTailscale={() => void act((reach) => reach.refreshTailscale())} />
    </div>
  );
}
