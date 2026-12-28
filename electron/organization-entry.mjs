import environments from "./environments.cjs";

export const ORGANIZATION_DEEP_LINK = "perseva://organization";
const RESTART_FIELD = "desktopOrganizationSettingsPending";

// This is an action, not a router: never accept a destination or credential.
export const isOrganizationDeepLink = value => value === ORGANIZATION_DEEP_LINK;
export function takeOrganizationDeepLink(argv) {
  let found = false;
  // Relaunch reuses process.argv: consume only this one-shot action, leaving flags and other links untouched.
  for (let index = argv.length - 1; index >= 0; index--) {
    if (!isOrganizationDeepLink(argv[index])) continue;
    argv.splice(index, 1);
    found = true;
  }
  return found;
}
export const organizationRestartIntent = credentials => credentials?.[RESTART_FIELD] === true;
export function withoutOrganizationRestartIntent(credentials) {
  const next = { ...credentials };
  delete next[RESTART_FIELD];
  return next;
}

export function createOrganizationEntry({ readState, confirm, saveEnvironments, clearRestartIntent, openLocalSettings }) {
  let pending = null;

  async function enter() {
    const before = readState().environments;
    // Read now: the state may be changed in place while the question is open.
    const chosen = before.activeId;
    const remote = environments.activeEnvironment(before);
    if (remote) {
      if (!await confirm({ name: remote.name, origin: remote.origin })) return false;
      if (readState().environments.activeId !== chosen) throw new Error("The selected server changed. Choose organization sign-in again.");
      await saveEnvironments(environments.withActive(readState().environments, environments.LOCAL_ID));
    }
    await openLocalSettings();
    return true;
  }

  return {
    request() {
      if (!pending) pending = enter().finally(() => { pending = null; });
      return pending;
    },
    async restore() {
      const state = readState();
      if (!state.restartIntent) return false;
      await saveEnvironments(environments.withActive(state.environments, environments.LOCAL_ID));
        // Document loading is not React readiness: keep the intent until the Organisation panel acknowledges its mount.
      await openLocalSettings();
      return true;
    },
    async settingsOpened() {
      const state = readState();
      if (!state.restartIntent || environments.activeEnvironment(state.environments)) return false;
      await clearRestartIntent();
      return true;
    },
  };
}
