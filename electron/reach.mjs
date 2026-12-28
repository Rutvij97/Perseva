// The ways into this computer's own server that the person switches on under Settings → Connect phone: the same Wi-Fi
// and Tailscale. `reach-settings.json` in the app's user data keeps the two switches; both start off.
import fs from "node:fs";
import path from "node:path";

const OFF = Object.freeze({ wifi: false, tailscale: Object.freeze({ on: false, name: null }) });
const tailnetName = (value) => (typeof value === "string" && /\.ts\.net$/i.test(value) ? value : null);

/** Anything unreadable is "off": these switches open network listeners. */
export function readReachSettings(raw) {
  if (!raw || typeof raw !== "object") return OFF;
  const tailscale = raw.tailscale && typeof raw.tailscale === "object" && raw.tailscale.on === true ? { on: true, name: tailnetName(raw.tailscale.name) } : OFF.tailscale;
  return { wifi: raw.wifi === true, tailscale };
}

/** "Your other computers" on Tailscale as the retired phone helper kept it, for an install that upgrades with it on. */
export function retiredTailnetShare(userData, files = fs) {
  try {
    const shared = JSON.parse(files.readFileSync(path.join(userData, "companion-settings.json"), "utf8"))?.routes?.tailscale;
    return shared?.on === true && shared.computers === true ? { tailscale: { on: true, name: shared.name } } : null;
  } catch {
    return null;
  }
}

/**
 * `lanShare` and `tailnetShare` open and close the server's two doors. `check()` is checkTailscale. `refusal()` is why an
 * organization's policy keeps remote access off, or null. `seed()` gives the switches of an install that has no file yet.
 */
export function createReach({ file, lanShare, tailnetShare, check, refusal = () => null, seed = () => null, files = fs }) {
  let settings = null;
  const load = () => {
    if (settings) return settings;
    try {
      settings = readReachSettings(JSON.parse(files.readFileSync(file(), "utf8")));
    } catch (error) {
      settings = error?.code === "ENOENT" ? readReachSettings(seed()) : OFF;
    }
    return settings;
  };
  const save = (next) => {
    settings = next;
    const target = file();
    files.mkdirSync(path.dirname(target), { recursive: true });
    const draft = `${target}.${process.pid}.tmp`;
    files.writeFileSync(draft, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
    files.renameSync(draft, target);
  };
  const allowedOrThrow = () => {
    const why = refusal();
    if (why) throw new Error(why);
  };
  /** The shape the tailnet share reads. */
  const tailnetRoute = () => ({ on: load().tailscale.on, computers: load().tailscale.on, name: load().tailscale.name });
  let tailscaleAsked = 0;

  const api = {
    wifi: () => load().wifi,
    tailnetRoute,
    state: () => ({
      wifi: { ...lanShare.state(), on: load().wifi },
      tailscale: { ...tailnetShare.state(), on: load().tailscale.on, name: load().tailscale.name },
      blocked: refusal(),
    }),
    async setWifi(on) {
      if (on) allowedOrThrow();
      save({ ...load(), wifi: on === true });
      await lanShare.apply(on === true);
      return api.state();
    },
    /** Asks Tailscale for this computer's name before switching on; a Tailscale that is not ready changes nothing. */
    async setTailscale(on) {
      // The check takes a while: the switch may be set again before it answers, and the last setting is the one kept.
      const asked = ++tailscaleAsked;
      if (on) {
        allowedOrThrow();
        const result = await check();
        if (asked !== tailscaleAsked) return api.state();
        if (result.state !== "ready") return { ...api.state(), tailscaleProblem: result.state };
        save({ ...load(), tailscale: { on: true, name: result.name } });
      } else {
        save({ ...load(), tailscale: OFF.tailscale });
      }
      await tailnetShare.apply(tailnetRoute());
      return api.state();
    },
    /** Check again: HTTPS and the name get another try, only while the switch is on. */
    async refreshTailscale() {
      if (!load().tailscale.on) return api.state();
      const asked = tailscaleAsked;
      const result = await check();
      if (asked !== tailscaleAsked || !load().tailscale.on) return api.state();
      if (result.state !== "ready") return { ...api.state(), tailscaleProblem: result.state };
      save({ ...load(), tailscale: { on: true, name: result.name } });
      await tailnetShare.apply(tailnetRoute());
      return api.state();
    },
    /** Every channel is the desktop window's own (`localOnly`). */
    install(ipcMain, localOnly) {
      const handle = (channel, run) => ipcMain.handle(channel, localOnly(channel, run));
      handle("reach:state", () => api.state());
      handle("reach:wifi", (_event, on) => api.setWifi(on === true));
      handle("reach:tailscale", (_event, on) => api.setTailscale(on === true));
      handle("reach:refresh-tailscale", () => api.refreshTailscale());
    },
  };
  return api;
}
