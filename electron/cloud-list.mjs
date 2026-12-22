/** The Admin's colour swatches, and the saved colour (environments.cjs ENTRY_COLORS) each is shown in here; slate is
 * the plain one. */
export const CLOUD_SWATCH_COLORS = Object.freeze({ blue: "blue", green: "teal", amber: "yellow", rose: "red", violet: "purple", slate: null });
export const CLOUD_SWATCHES = Object.freeze(Object.keys(CLOUD_SWATCH_COLORS));
/** Each status as the app's machine summary (cloud-home.mjs CLOUD_MACHINE_STATUSES) reads it; a Cloud still at checkout
 * has none yet, and one offline is opened, so its own screen says it does not answer. */
const MACHINE_STATUS = Object.freeze({ setting_up: "provisioning", ready: "ready", stopped: "stopped", payment_problem: "payment-problem", ended: "stopped", offline: "ready" });
/** How far along each setup step is, for an Admin that names the step only. */
const STEP_PROGRESS = Object.freeze({ reserving: 0.15, storage: 0.4, starting: 0.65, checking: 0.9 });
/** What this app says of a listed Cloud it doesn't open, on this computer's own screen (never by its address): it has ended
 * (stopped too), its checkout wasn't finished, its payment has a problem, or it is being set up. Null for one that opens:
 * ready, or offline (its own screen then says it doesn't answer). */
export function cloudState(cloud) {
  const status = cloud?.status;
  return status === "ended" || status === "stopped" ? "ended" : status === "checkout" ? "checkout" : status === "payment_problem" ? "payment"
    : status === "setting_up" ? "setup" : null;
}
/** Whether `version` is an older release than `latest`, compared number by number; false when either isn't plain
 * numbers (a build of its own), so no reminder is ever guessed. */
export function olderRelease(version, latest) {
  const parts = text => (typeof text === "string" && /^\d+(?:\.\d+){1,3}$/.test(text) ? text.split(".").map(Number) : null);
  const a = parts(version), b = parts(latest);
  if (!a || !b) return false;
  for (let at = 0; at < Math.max(a.length, b.length); at++) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) < (b[at] ?? 0);
  return false;
}

/** A Cloud this person owns that is no team's: a world of their own. Never a server that only signed in with their
 * account (`managed: false`): Perseva neither runs nor vouches for it, so it is no Cloud of theirs to pair or lend to. */
export const ownCloud = cloud => Boolean(cloud) && cloud.teamId === null && cloud.role === "owner" && cloud.managed !== false;

/** The person's own servers and computers that signed in with their account: in the rail, each one theirs to connect. */
export const signedInServers = clouds => (Array.isArray(clouds) ? clouds.filter(cloud => cloud.managed === false) : []);
/** My Cloud as the verified session names it, for knowing it again after it moved to another provider: its address, its id
 * (the person's own Cloud the list has at that address; null without one), and every address it had before
 * (`formerOrigins`, the summary's and the list's). Null while the session names no My Cloud. */
export function myCloudOf(state) {
  const machine = state?.status === "connected" ? state.machine : null;
  if (!machine) return null;
  const origin = machine.origin ?? null;
  const listed = origin && Array.isArray(state.clouds) ? state.clouds.find(cloud => ownCloud(cloud) && cloud.origin === origin) ?? null : null;
  return { origin, id: listed?.id ?? null, formerOrigins: [...new Set([...(machine.formerOrigins ?? []), ...(listed?.formerOrigins ?? [])])] };
}

/** Every Cloud of the person's own besides the primary (My Cloud): each a place of its own, as a team's Cloud is. */
export function otherOwnClouds(clouds) {
  return Array.isArray(clouds) ? clouds.filter(cloud => ownCloud(cloud) && !cloud.primary) : [];
}

/** The Cloud as the app's machine summary (cloud-home.mjs parseCloudSummary's shape); null while it is still at checkout. */
export function cloudMachine(cloud) {
  const status = cloud ? MACHINE_STATUS[cloud.status] : undefined;
  if (!status) return null;
  return { status, ...(cloud.origin ? { origin: cloud.origin } : {}), ...(status === "provisioning" && cloud.setup?.step ? { setup: { step: cloud.setup.step } } : {}) };
}

/** How far along a setup step is (0 to 1). */
export const stepProgress = step => (Object.hasOwn(STEP_PROGRESS, step) ? STEP_PROGRESS[step] : 0);

/** How far a Cloud being set up is (0 to 1), from the Admin's progress or else its step; 0 while it waits for its
 * payment, null once it is not being set up. */
export function cloudSetupProgress(cloud) {
  if (cloud?.status === "checkout") return 0;
  if (cloud?.status !== "setting_up") return null;
  return cloud.setup?.progress ?? stepProgress(cloud.setup?.step);
}

/** The colour a Cloud is shown in here: its swatch's, or none (slate, or no colour chosen). */
export const swatchColor = swatch => (Object.hasOwn(CLOUD_SWATCH_COLORS, swatch) ? CLOUD_SWATCH_COLORS[swatch] : null);

/** The colour the Admin keeps for My Cloud (`home`) and each team's Cloud, where one was chosen there (environments.cjs
 * withListedColors): the person's other Clouds take theirs with the rest of their saved place. */
export function listedColors(clouds) {
  return Array.isArray(clouds) ? clouds.filter(cloud => cloud.color !== null && cloud.managed !== false && (cloud.primary || cloud.teamId !== null))
    .map(cloud => ({ ...(cloud.primary ? { home: true } : { teamId: cloud.teamId }), color: swatchColor(cloud.color) })) : [];
}

/** A Cloud of the person's own besides My Cloud, as a saved place (environments.cjs withOwnCloud): its id, name, colour and address. */
export function ownCloudPlaces(clouds) {
  return otherOwnClouds(clouds).filter(cloud => cloud.origin).map(cloud => ({ id: cloud.id, role: cloud.role, name: cloud.name, color: swatchColor(cloud.color), origin: cloud.origin }));
}
/** The name and colour the Admin lists the account's own machine's Cloud under, for its saved place; null when the
 * session lists none. */
export function homeLook(state) {
  const machine = state?.status === "connected" ? state.machine : null;
  const listed = machine?.origin && Array.isArray(state.clouds) ? state.clouds.find(cloud => ownCloud(cloud) && cloud.origin === machine.origin) : null;
  return listed?.name ? { name: listed.name, color: swatchColor(listed.color) } : null;
}
