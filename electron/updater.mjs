// macOS auto-update requires a signed app, so this runs only when packaged. electron-updater is vendored
// because the packaged app ships no node_modules.
import { app, clipboard, dialog, ipcMain, shell } from "electron";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  HAND_OFF_PACKAGE_TYPES,
  linuxPackageType,
  packageInstallCommand,
  stagedInstallFile,
} from "./package-install-command.mjs";
import { canInstallElevated, installPackageElevated } from "./elevated-install.mjs";
import { appReleaseSource, createReleaseNotice, selfUpdatingMacApp } from "./release-notice.mjs";
import { releaseSingleInstanceLock } from "./single-instance.mjs";
import { openBlankTerminal } from "./terminal-launch.mjs";
import { UPDATE_TEXT } from "./update-errors.mjs";
import { createUpdaterCoordinator } from "./updater-coordinator.mjs";
import { createQuietInstall, installFailed, launchAfter, LOOK_EVERY_MS, updateSeen } from "./update-when-quiet.mjs";

export { quietSignals } from "./update-when-quiet-main.mjs";

const require = createRequire(import.meta.url);

let autoUpdater = null;
let win = null;
let state = { status: "idle" };
let updaterCoordinator = null;
let pageAllowed = () => false;
let quiet = null;
let launch = null;
/** Where these updaters install without asking anything: Squirrel.Mac, and the per-user NSIS installer run silently. */
const QUIET_PLATFORMS = new Set(["darwin", "win32"]);

function quietRecord() {
  const file = join(app.getPath("userData"), "update-when-quiet.json");
  return {
    read: () => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } },
    write: (value) => {
      try {
        writeFileSync(`${file}.tmp`, JSON.stringify(value ?? null), { mode: 0o600 });
        renameSync(`${file}.tmp`, file);
      } catch {
      }
    },
  };
}

function launched() {
  launch ??= app.isPackaged && QUIET_PLATFORMS.has(process.platform)
    ? launchAfter(quietRecord(), { version: app.getVersion() })
    : { hidden: false, updated: null };
  return launch;
}

/** This launch is a quiet install's reopening while the window was closed: it stays closed. macOS activates the app it
 * reopens, so the app hands the focus back at once. */
export function reopenedOutOfSight() {
  const { hidden } = launched();
  if (hidden && process.platform === "darwin") app.hide();
  return hidden;
}

function view() {
  return {
    ...state,
    ...(quiet && state.status === "downloaded" ? { installsByItself: quiet.promises(state.version) } : {}),
    ...(launch?.updated ? { updated: launch.updated } : {}),
  };
}

function updaterLogger() {
  const directory = app.getPath("logs");
  const file = join(directory, "updater.log");
  const write = (level, values) => {
    try {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const message = values
        .map((value) => (value instanceof Error ? value.stack ?? value.message : String(value)))
        .join(" ");
      appendFileSync(file, `[${new Date().toISOString()}] [${level}] ${message}\n`, { mode: 0o600 });
    } catch {
    }
  };
  return Object.fromEntries(["debug", "info", "warn", "error"].map((level) => [level, (...values) => write(level, values)]));
}

// electron-updater would install a .deb through a polkit root prompt and `dpkg -i` (no dependency resolution) over the running app.
// A .deb is installed by elevated-install.mjs when a password prompt can be shown; every system package otherwise gets the hand-off below.
const HAND_OFF_TYPES = new Set(HAND_OFF_PACKAGE_TYPES);

// The command is never executed for the person, so nothing here becomes a process argument.
export function handOffDownloadedPackage(packageType) {
  return async (files) => {
    const target = stagedInstallFile(files);
    const command = packageInstallCommand(packageType, target);
    clipboard.writeText(command);
    return { command, terminalOpened: await openBlankTerminal() };
  };
}

export function installDownloadedPackage(files, { sha512 } = {}) {
  return installPackageElevated({ file: stagedInstallFile(files), sha512 });
}

// The install replaced the files under this process, so reopen at once; the lock goes first or the new copy exits (see main.mjs).
function relaunchAfterInstall() {
  releaseSingleInstanceLock(app);
  app.relaunch();
  app.quit();
}

function setState(patch) {
  const { messageCode: _stale, messageKey: _key, messageParams: _params, ...kept } = state;
  state = { ...(Object.hasOwn(patch, "message") ? kept : state), ...patch };
  if (quiet && patch.status === "error") installFailed(quietRecord());
  try {
    const contents = win?.webContents;
    if (contents && pageAllowed({ sender: contents, senderFrame: contents.mainFrame })) contents.send("update:state", view());
  } catch {
  }
}
/** How long a server's page's answer stands before it may ask again: one click never opens a second dialog. */
export const SERVER_PAGE_ASK_COOLDOWN_MS = 10_000;
let serverPageAsk = null;

async function askForServerPage(confirmRestart, server) {
  if (!updaterCoordinator) return "unavailable";
  if (state.status !== "downloaded") await updaterCoordinator.check(true);
  if (state.status === "downloaded") {
    if (!(await confirmRestart(state.version ?? "", server))) return "later";
    updaterCoordinator.install();
    return "installing";
  }
  if (state.status === "downloading" || state.status === "preparing" || state.status === "available") return "downloading";
  return state.status === "error" ? "failed" : "current";
}

/** What a server's page learns when it asks for this app's own update; never the updater's state. Asks at once share
 * one answer, and that answer stands for SERVER_PAGE_ASK_COOLDOWN_MS. `server`: the asking page's address, for the dialog. */
export function updateForServerPage(confirmRestart, server = "", now = Date.now) {
  if (serverPageAsk && (!serverPageAsk.done || now() - serverPageAsk.done < SERVER_PAGE_ASK_COOLDOWN_MS)) return serverPageAsk.answer;
  const ask = { done: 0, answer: null };
  ask.answer = askForServerPage(confirmRestart, server).finally(() => { ask.done = now(); });
  serverPageAsk = ask;
  return ask.answer;
}

/** `serverPage`: the address of the page this app's window shows when it may ask for this app's update
 * (`update:for-server-page`), a server from the Server menu newer than the app; null for any other sender. Nothing restarts
 * until `confirmRestart`, this app's own dialog naming that address, says so. */
export function registerUpdaterIpc({ pageAllowed: allowed, serverPage = () => null, confirmRestart = async () => false }) {
  pageAllowed = allowed;
  const guarded = (channel, handler) => (event) => {
    if (!pageAllowed(event)) throw new Error(`${channel} is only available in this app's window`);
    return handler();
  };
  ipcMain.handle("update:get-state", guarded("update:get-state", view));
  ipcMain.handle("update:check", guarded("update:check", () => updaterCoordinator?.check(true)));
  ipcMain.handle("update:install", guarded("update:install", () => updaterCoordinator?.install()));
  ipcMain.handle("update:for-server-page", (event) => {
    const server = serverPage(event);
    if (!server) throw new Error("update:for-server-page is only available to the page this app's window shows");
    return updateForServerPage(confirmRestart, server);
  });
  ipcMain.handle("update:seen", guarded("update:seen", () => {
    if (!launch?.updated) return;
    updateSeen(quietRecord());
    launch = { ...launch, updated: null };
    setState({});
  }));
}

// macOS keeps the process (and updater) alive after its window closes, so each new window is retargeted here.
export function attachUpdaterWindow(mainWindow) {
  win = mainWindow;
}

/** Where this build's releases are published: the `repository` its own package.json names, or null. */
function ownReleases() {
  try {
    return appReleaseSource(JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8")).repository);
  } catch {
    return null;
  }
}

/** A version the person put off is not asked about again at the next launch. */
function putOffRecord() {
  const file = join(app.getPath("userData"), "update-put-off.json");
  return {
    read: () => { try { return JSON.parse(readFileSync(file, "utf8")).version ?? null; } catch { return null; } },
    write: (version) => { try { writeFileSync(file, JSON.stringify({ version }), { mode: 0o600 }); } catch { /* asked again next launch */ } },
  };
}

/** `own`: whether this build follows releases at all; unset, it does when its package names where they are published.
 * A test of the updater sets it. While a build follows none the updater stays idle and asks nobody. */
export const releaseChannel = { own: undefined };

/** `signals` (quietSignals): what tells a quiet moment; without them a downloaded update installs only on Restart or quit.
 * `t` gives this app's own words for the notice a build that cannot replace itself shows; `window` is what it is shown over. */
export function startUpdater(signals = null, { t = (key) => key, window = () => null } = {}) {
  const source = app.isPackaged ? ownReleases() : null;
  if (!app.isPackaged || !(releaseChannel.own ?? source !== null)) {
    updaterCoordinator = null;
    setState({ status: "idle" });
    return;
  }
  if (source && process.platform === "darwin") {
    // Which of the two this Mac app gets is known once codesign has answered; until then nothing is checked.
    setState({ status: "idle" });
    void selfUpdatingMacApp(app.getAppPath().replace(/\/Contents\/Resources\/app(\.asar)?$/, "")).then((able) => (able ? startSelfUpdater(signals) : startReleaseNotice(source, { t, window })));
    return;
  }
  startSelfUpdater(signals);
}

/** A build that cannot replace itself: it says a version is out and opens that release's page. */
function startReleaseNotice(source, { t, window }) {
  updaterCoordinator = createReleaseNotice({
    current: app.getVersion(), source, remembered: putOffRecord(), setState, log: (line) => updaterLogger().info(line),
    open: (url) => shell.openExternal(url),
    ask: async (version) => {
      const words = { type: "info", message: t("native.dialog.newVersion.title", { version }), detail: t("native.dialog.newVersion.detail", { current: app.getVersion() }),
        buttons: [t("native.dialog.newVersion.download"), t("native.dialog.newVersion.later")], defaultId: 0, cancelId: 1 };
      const shownOver = window();
      const choice = shownOver && !shownOver.isDestroyed() ? await dialog.showMessageBox(shownOver, words) : await dialog.showMessageBox(words);
      return choice.response === 0 ? "download" : "later";
    },
  });
  setTimeout(() => void updaterCoordinator?.check(), 15_000).unref?.();
  setInterval(() => void updaterCoordinator?.check(), 6 * 60 * 60 * 1000).unref?.();
}

/** A build that replaces itself, through the vendored updater. */
function startSelfUpdater(signals) {
  try {
    ({ autoUpdater } = require("./vendor/electron-updater.cjs"));
  } catch {
    updaterCoordinator = null;
    setState({ status: "error", message: UPDATE_TEXT.unavailable, messageCode: "unavailable" });
    return;
  }
  // The coordinator starts each download itself, so it owns macOS staging and quiet failures.
  autoUpdater.autoDownload = false;
  autoUpdater.logger = updaterLogger();

  // Broadcast the install flavour before the first check so the banner never offers a restart it cannot deliver.
  const packageType = linuxPackageType({ readMarker: (file) => (existsSync(file) ? readFileSync(file, "utf8") : null) });
  const handOff = HAND_OFF_TYPES.has(packageType);
  // On macOS this also starts Squirrel.Mac's native staging at once; a system package is never installed on quit.
  autoUpdater.autoInstallOnAppQuit = !handOff;
  const elevated = packageType === "deb" && canInstallElevated();
  setState({ installMode: handOff && !elevated ? "handoff" : "restart" });
  updaterCoordinator = createUpdaterCoordinator(autoUpdater, setState, {
    handOffInstall: handOff ? handOffDownloadedPackage(packageType) : null,
    elevatedInstall: elevated ? installDownloadedPackage : null,
    relaunch: elevated ? relaunchAfterInstall : null,
    nativeStaging: process.platform === "darwin",
  });
  if (signals && QUIET_PLATFORMS.has(process.platform)) {
    launched();
    quiet = createQuietInstall({ updater: updaterCoordinator, signals, record: quietRecord(), version: app.getVersion(),
      log: (line) => autoUpdater.logger?.info?.(line) });
    setInterval(() => void quiet?.look(), LOOK_EVERY_MS).unref?.();
    signals.watch(() => quiet?.look());
    setState({});
  }

  setTimeout(() => void updaterCoordinator?.check(), 15_000).unref?.();
  setInterval(() => void updaterCoordinator?.check(), 60 * 60 * 1000).unref?.();
}
