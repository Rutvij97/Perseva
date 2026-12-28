import type { LocaleKey } from "@/locales";

/** How this computer's own server can be reached, as the desktop app reports it (electron/reach.mjs). */
export interface ReachState {
  wifi: { on: boolean; url: string | null; problem: string | null };
  tailscale: { on: boolean; name: string | null; origin: string | null; https: boolean; problem: string | null };
  /** Why an organization's policy keeps remote access off, or null. */
  blocked: string | null;
  /** Why Tailscale could not be switched on just now. */
  tailscaleProblem?: string;
}

export interface ReachBridge {
  state(): Promise<ReachState>;
  setWifi(on: boolean): Promise<ReachState>;
  setTailscale(on: boolean): Promise<ReachState>;
  refreshTailscale(): Promise<ReachState>;
}

// SAFETY: the preload owns this narrow bridge; browser builds are guarded by the optional lookup.
export const reachBridge = (): ReachBridge | null => (globalThis as { psv?: { reach?: ReachBridge } }).psv?.reach ?? null;

const TAILSCALE_PROBLEMS: Record<string, LocaleKey> = {
  "not-installed": "remote.tailscale.notInstalled",
  "signed-out": "remote.tailscale.signIn",
  "no-cli": "remote.tailscale.noCli",
  "not-running": "remote.tailscale.notRunning",
  "needs-permission": "remote.tailscale.needsPermission",
  "not-listening": "devices.computers.waiting",
};

/** The desktop app's own page for this computer: not a browser or a server's page. */
export const pageIsThisComputer = (): boolean => Boolean(reachBridge());

/** The words for Tailscale's state on this computer; null while there is nothing to say. */
export function tailscaleProblemKey(state: ReachState): LocaleKey | null {
  const problem = state.tailscaleProblem ?? (state.tailscale.on && !state.tailscale.origin ? state.tailscale.problem ?? "not-listening" : null);
  return problem ? TAILSCALE_PROBLEMS[problem] ?? "devices.computers.waiting" : null;
}

/** A phone can pair once the server answers somewhere other than this computer itself. */
export const reachable = (state: ReachState): boolean => Boolean(state.wifi.url || state.tailscale.origin);
