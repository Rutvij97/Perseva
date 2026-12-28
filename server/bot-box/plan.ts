// The bot box's plan: what one boxed process sees, as a list of mounts and the bubblewrap argv that makes it.
//
// What the box sees:
//   - the image's code read-only: /usr (with /bin, /lib, /lib64 and /sbin as the links a merged-/usr Debian has), /etc,
//     /opt (the bots' browser) and the server's own code folder, so the engine CLIs and the proxies they start run;
//   - its HOME read-write (the engine's own login and settings live there), with the server's data folder replaced by an
//     empty private folder, so messages.db, config.json, logins, other bots' folders and the server's sockets are not there,
//     and its .ssh read-only, since the server itself runs ssh with that folder's config;
//     on a Team Cloud that HOME is the audience's engine home instead (server/engine-homes), with only the team's engine
//     sign-ins bound into it, so no other audience's transcripts are there;
//   - put back inside that empty folder: this turn's working folder, the bot's own folder (workspaces/<bot>) and what the
//     caller names (the turn's permission socket, a read-only file the command line points at); and, read-only, the
//     bot's own SOUL.md (bots/<bot>/SOUL.md, which it may read but never write) and the engines Perseva installed
//     there, whole, since npm's bin links point into the prefix by relative paths;
//   - a private /proc (its own PID namespace: other turns' processes do not exist for it), /dev, /tmp and /run;
//   - of /sys, only the machine's CPU list, read-only;
//   - a network namespace with loopback only. Two loopback ports inside are bridged to unix sockets bound in from outside:
//     the egress gate (every connection to the internet goes through it) and the harness gate (only /api/internal/
//     routes of this server). Nothing else on the server's loopback is reachable. A box that waits for a sign-in callback
//     also dials out to one more socket, through which the server reaches the box's own loopback, never the other way.
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { workProjectFilesFor } from "../work-project-paths.ts";

export type BoxNet = "isolated" | "shared";

/** One line of the plan. `bind` is read-write, `ro` read-only; `tmpfs` an empty private folder; `symlink` a link. */
export type Mount =
  | { kind: "ro" | "bind"; source: string; target: string; optional?: boolean }
  | { kind: "tmpfs" | "proc" | "dev" | "dir"; target: string }
  | { kind: "symlink"; link: string; target: string };

export interface BoxBridge { port: number; socket: string; name: string }

/** What the box runner knows once, at start. */
export interface BoxSetup {
  dataDir: string;
  /** The server's HOME: the engines' logins and settings. */
  home: string;
  /** Folders of code the box may read: the server's own files, the bots' browser. */
  codeRoots: readonly string[];
  /** Folders of engine code Perseva installed in the data folder, read-only at their own paths; absent ones are skipped. */
  engineRoots: readonly string[];
  /** Host unix sockets bridged to loopback ports inside the box, when the box has its own network. */
  bridges: readonly BoxBridge[];
  /** The descriptor number the box reads its seccomp filter from (`--seccomp FD`), or none. */
  seccompFd?: number;
  /** Test knobs; production passes none. */
  mutate?: ReadonlySet<BoxMutation>;
}

/** Each removes one protection, so a test can prove the matching check fails without it. */
export type BoxMutation = "bind-data" | "bind-otherws" | "share-pid" | "share-net" | "env-all" | "tmp-shared" | "no-seccomp" | "engines-rw";
export const BOX_MUTATIONS: readonly BoxMutation[] = ["bind-data", "bind-otherws", "share-pid", "share-net", "env-all", "tmp-shared", "no-seccomp", "engines-rw"];

export interface BoxRequest {
  command: string;
  args: readonly string[];
  cwd?: string;
  /** The environment the caller built for the process; the plan keeps only the allowed names (env.ts). */
  env: Record<string, string | undefined>;
  /** Names of `env` this process keeps although the allow-list or the workspace-credential deny would drop them: the keys
   * the person saved for this engine. Never a never-list or `PSV_` name. */
  allowEnv?: readonly string[];
  /** More read-write paths: a permission socket, a browser profile. */
  rw?: readonly string[];
  /** More read-only paths. */
  ro?: readonly string[];
  /** `shared`: the host's network (a browser, which already goes through its own gate). Default `isolated`. */
  net?: BoxNet;
  /** The bot whose own folder (workspaces/<bot>) is put back; derived from a task-workspace cwd when absent. */
  botId?: string;
  /** One process serves every conversation of the bot (a shared OpenCode process): all of the bot's conversation folders
   * are read-write and all of their uploads read-only, in place of only the starting conversation's. */
  botThreads?: boolean;
  /** A Team Cloud audience's engine home, bound read-write in place of the server's HOME, none of which the box then has. */
  home?: string;
  /** Files bound read-write over their names in `home`: the team's engine sign-ins. */
  shared?: ReadonlyArray<{ source: string; target: string }>;
  /** The command, its arguments and its environment are a server someone configured (an MCP server a bot may have
   * added), not ones Perseva built. Security: none of them puts anything of the data folder in the box but the
   * bot's own folders, so an environment value naming a folder there is not made writable. */
  configured?: boolean;
  /** A host unix socket the box dials out to, so the server can reach a port the engine listens on inside the box's own
   * network, such as a sign-in's callback. Only an isolated box has one. */
  relay?: string;
}

export interface BoxPlan {
  mounts: Mount[];
  /** bubblewrap's own options, before `--` and the command. */
  options: string[];
  net: BoxNet;
  /** The paths read-write inside, for the self-report and tests. */
  writable: string[];
  botId: string | null;
  /** What the box itself sets for the process, over what the caller gave. */
  env: Record<string, string>;
}

export const IN_BOX_SOCKET_DIR = "/run/psv";
export const RELAY_SOCKET_NAME = "relay";
export const BOX_HOSTNAME = "psv-box";
const ID = /^[A-Za-z0-9_-]{1,128}$/;

/** `child` is `parent` or below it. */
export function under(child: string, parent: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** The bot and conversation of a task workspace (`<data>/task-workspaces/<bot>/<thread>`), or null. */
export function taskWorkspaceIds(cwd: string, dataDir: string): { botId: string; threadId: string } | null {
  const rel = relative(join(dataDir, "task-workspaces"), cwd).split(sep);
  if (rel.length < 2 || !ID.test(rel[0]!) || !ID.test(rel[1]!) || rel[0] === ".." ) return null;
  return { botId: rel[0]!, threadId: rel[1]! };
}

/** The server-owned folder holding a conversation's uploads for its boxes (server/box-attachments.ts), bound read-only. */
export function boxUploadsDir(dataDir: string, botId: string, threadId: string): string {
  return join(dataDir, "box-uploads", botId, threadId);
}

/** Absolute paths on the command line (`/x/y` or `--flag=/x/y`), which the engine must be able to read. */
export function argvPaths(args: readonly string[]): string[] {
  const paths: string[] = [];
  for (const arg of args) {
    const optionValue = arg.startsWith("--") && arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : arg;
    const value = optionValue.startsWith("@") ? optionValue.slice(1) : optionValue;
    if (isAbsolute(value) && value.length > 1 && !paths.includes(value)) paths.push(resolve(value));
  }
  return paths;
}

/** Environment values that name folders the engine writes: its own config and caches. */
export const PATH_ENV_NAMES = ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "GROK_HOME", "OPENCODE_HOME", "HERMES_HOME", "GEMINI_HOME", "TMPDIR"] as const;

/** The only part of /sys the box has: how many CPUs the machine has. Programs built with TCMalloc (Google's Antigravity
 * runtime) read `possible` at start and stop themselves (SIGABRT, exit 134) when it is missing. */
export const CPU_LIST_FILES = ["/sys/devices/system/cpu/possible", "/sys/devices/system/cpu/online"] as const;

/** Folders the box always has its own copy of, so no setting may put the host's back. */
const PRIVATE_INSIDE = ["/tmp", "/var/tmp", "/run", "/dev", "/proc"];

function assertReadOnlySource(source: string): void {
  try {
    const stat = statSync(source);
    if (stat.isFile() && stat.nlink > 1) {
      throw new Error(`The bot box refuses a multiply-linked read-only file: ${source}; grant a separate single-link copy instead.`);
    }
  } catch (error) {
    if (!["ENOENT", "EACCES", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
}

/** Under the server account's home: read by a boxed bot, never written. See planBox. */
const HOST_RUN_FOLDERS = [".config/containers", ".config/systemd", ".local/share/containers", ".local/share/systemd", ".docker"];
const HOST_RUN_FILES = [".profile", ".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".zshrc", ".zshenv", ".zprofile", ".zlogin"];

/** Claude Code's name for a working folder's transcripts, under `projects` in its own folder. */
const claudeProject = (folder: string) => folder.replace(/[^a-zA-Z0-9]/g, "-");

/** A bot's own Claude transcripts for a folder other bots work in too, kept in the data folder like its Codex stores. */
export const claudeOwnDir = (dataDir: string, botId: string) => join(dataDir, "claude-own", botId);

/** Claude keeps every conversation's transcript in one folder, a sub-folder per working folder. The transcripts this
 * bot may have: its own folders', and its starting folder's. A starting folder that is not the bot's own (a project's,
 * one the person chose) holds every bot's transcripts under one name, so this bot's are kept apart in `apart` and put
 * where Claude looks. Each folder is made here so that what Claude writes there stays. */
function ownClaudeTranscripts(projects: string, ownFolders: readonly string[], cwd: string | null, apart: string): Mount[] | null {
  const made = (folder: string): boolean => { try { mkdirSync(folder, { recursive: true, mode: 0o700 }); return true; } catch { return false; /* one that cannot be made is one Claude starts afresh in */ } };
  let names: string[];
  // Claude's home with no transcripts folder yet: made now, so the first conversation's is kept apart like every later one.
  // No home at all: Claude has never run here, and there is nothing of anyone's to hide.
  try { names = readdirSync(projects); } catch { if (!existsSync(dirname(projects)) || !made(projects)) return null; names = []; }
  const own = ownFolders.map(claudeProject);
  const mine = (name: string) => own.some((prefix) => name === prefix || name.startsWith(`${prefix}-`));
  const start = cwd ? claudeProject(cwd) : null;
  const mounts: Mount[] = names.filter(mine).map((name) => ({ kind: "bind", source: join(projects, name), target: join(projects, name) }));
  if (start && !mine(start)) { if (made(join(apart, "projects", start))) mounts.push({ kind: "bind", source: join(apart, "projects", start), target: join(projects, start) }); }
  else if (start && !names.includes(start) && made(join(projects, start))) mounts.push({ kind: "bind", source: join(projects, start), target: join(projects, start) });
  return mounts;
}

/** Folders beside Claude's transcripts that hold what its conversations did: copies of files before each edit, shell
 * and environment snapshots, logs, plans, to-do lists, pasted text and copies of its settings file. */
export const CLAUDE_OWN_FOLDERS = ["file-history", "session-env", "shell-snapshots", "debug", "plans", "sessions", "todos", "backups", "paste-cache"] as const;
/** A bot's own Gemini chats and checkpoints, which Gemini keeps by project for every bot in one home. */
export const geminiOwnDir = (dataDir: string, botId: string) => join(dataDir, "gemini-own", botId);
export const GEMINI_OWN_FOLDERS = ["history", "tmp"] as const;

/** An engine keeps these folders for every bot in one home. A boxed bot's are its own, kept in `own` and put where the
 * engine looks; each is made in both places first, so what the engine writes there stays the bot's. Nothing where the
 * engine has no home here. One that could not be made is a line bubblewrap refuses, and the turn says so: the shared
 * folder is never shown instead. */
function ownRecordFolders(engineHome: string, names: readonly string[], own: string): Mount[] {
  if (!existsSync(engineHome)) return [];
  return names.map((name): Mount => {
    let target = join(engineHome, name);
    try {
      mkdirSync(join(own, name), { recursive: true, mode: 0o700 });
      mkdirSync(target, { recursive: true, mode: 0o700 });
      target = realpathSync(target); // a plan's home may link it to the person's own: the line goes over what the link reaches
    } catch { /* see above */ }
    return { kind: "bind", source: join(own, name), target };
  });
}

/** A bot's own Codex stores, kept in the data folder where no box sees them unless they are put there. */
export const codexOwnDir = (dataDir: string, botId: string) => join(dataDir, "codex-own", botId);
/** Folders of a Codex home that hold what conversations said or made. */
export const CODEX_OWN_FOLDERS = ["sessions", "archived_sessions", "log", "generated_images", "shell_snapshots"] as const;
/** Where some Codex versions keep their databases inside the home: the bot's own goes over it, as over the folders above. */
const CODEX_SQLITE_FOLDER = "sqlite";
/** Files of a Codex home that record conversations: its databases with their journals, and its history lists. */
const CODEX_RECORD = /\.sqlite(?:-wal|-shm|-journal)?$|^(?:history|session_index)\.jsonl$/;

/** Codex keeps every conversation in one home: transcripts in folders by date, and databases that list them all. A boxed
 * bot's Codex gets folders of its own over the first, is told to keep its databases in a folder of its own (Codex's
 * CODEX_SQLITE_HOME), and finds an empty file where the shared ones are. Null where Codex has no home here. */
function ownCodexStores(homes: readonly string[], own: string): { mounts: Mount[]; sqlite: string } | null {
  const real = (path: string) => { try { return realpathSync(path); } catch { return null; } };
  const found = [...new Set(homes.map(real).filter((path): path is string => path !== null))];
  if (!found.length) return null;
  const empty = join(own, "empty"), sqlite = join(own, CODEX_SQLITE_FOLDER);
  try {
    for (const name of [...CODEX_OWN_FOLDERS, CODEX_SQLITE_FOLDER]) mkdirSync(join(own, name), { recursive: true, mode: 0o700 });
    closeSync(openSync(empty, "a", 0o600));
  } catch { /* what could not be made is a line bubblewrap refuses, and the turn says so: the shared stores are never shown instead */ }
  const mounts: Mount[] = [];
  const over = new Set<string>();
  for (const codex of found) {
    let names: string[];
    try { names = readdirSync(codex); } catch { continue; }
    // Codex makes these folders when it first needs them: made here first, so what that turn keeps is the bot's own too.
    for (const made of CODEX_OWN_FOLDERS) if (!names.includes(made)) try { mkdirSync(join(codex, made), { mode: 0o700 }); names.push(made); } catch { /* then Codex cannot make it either */ }
    for (const name of names) {
      const folder = (CODEX_OWN_FOLDERS as readonly string[]).includes(name) || name === CODEX_SQLITE_FOLDER;
      if (!folder && !CODEX_RECORD.test(name)) continue;
      // A plan's home links these to the person's own: the line goes over what the link reaches.
      const target = real(join(codex, name));
      if (!target || over.has(target)) continue;
      over.add(target);
      mounts.push(folder ? { kind: "bind", source: join(own, name), target } : { kind: "ro", source: empty, target });
    }
  }
  return { mounts, sqlite };
}

export function planBox(setup: BoxSetup, request: BoxRequest): BoxPlan {
  const mutate = setup.mutate ?? new Set<BoxMutation>();
  const dataDir = resolve(setup.dataDir), home = resolve(setup.home);
  const net: BoxNet = mutate.has("share-net") ? "shared" : request.net ?? "isolated";
  const mounts: Mount[] = [
    { kind: "ro", source: "/usr", target: "/usr" },
    { kind: "symlink", link: "/bin", target: "usr/bin" },
    { kind: "symlink", link: "/lib", target: "usr/lib" },
    { kind: "symlink", link: "/lib64", target: "usr/lib64" },
    { kind: "symlink", link: "/sbin", target: "usr/sbin" },
    { kind: "ro", source: "/etc", target: "/etc" },
    { kind: "ro", source: "/opt", target: "/opt", optional: true },
    { kind: "ro", source: "/var/lib", target: "/var/lib", optional: true },
    ...CPU_LIST_FILES.map((file): Mount => ({ kind: "ro", source: file, target: file, optional: true })),
  ];
  for (const root of setup.codeRoots) {
    const code = resolve(root);
    if (["/usr", "/etc", "/opt", "/var/lib"].some((base) => under(code, base))) continue;
    mounts.push({ kind: "ro", source: code, target: code });
  }
  mounts.push({ kind: "proc", target: "/proc" }, { kind: "dev", target: "/dev" });
  if (mutate.has("tmp-shared")) mounts.push({ kind: "bind", source: "/tmp", target: "/tmp" });
  else mounts.push({ kind: "tmpfs", target: "/tmp" });
  mounts.push({ kind: "tmpfs", target: "/var/tmp" }, { kind: "tmpfs", target: "/run" });

  const writable: string[] = [];
  const rw = (path: string) => {
    mounts.push({ kind: "bind", source: path, target: path });
    if (!writable.includes(path)) writable.push(path);
  };
  // HOME first; the data folder is replaced by an empty one right after, so the lines below put back only what is named.
  // An engine home lives in the data folder, so it goes back after that.
  const ownHome = request.home ? resolve(request.home) : null;
  if (!ownHome) rw(home);
  // The data folder is shown by HOME, or by /opt or /var/lib where a server keeps it: hidden under each alike.
  const dataShown = [home, "/opt", "/var/lib"].some((shown) => under(dataDir, shown));
  if (!mutate.has("bind-data")) {
    if (dataShown) mounts.push({ kind: "tmpfs", target: dataDir });
  } else {
    rw(dataDir);
  }
  if (ownHome) rw(ownHome);
  // The server runs ssh outside the box with this folder's config (server/vps-ssh.ts), where one line (ProxyCommand,
  // Match exec) is a command on the host: a boxed bot may read the folder and never write it. Where there is none, the
  // empty private folder stays in its place, so none can be made there either.
  if (!ownHome) {
    const ssh = join(home, ".ssh");
    mounts.push({ kind: "tmpfs", target: ssh }, { kind: "ro", source: ssh, target: ssh, optional: true });
    // The same for what the server's own account runs later, outside the box: the container tools' settings (a hook
    // or a credential helper there is a command on the host), its user services, and the shells' start-up files.
    for (const folder of HOST_RUN_FOLDERS) mounts.push({ kind: "tmpfs", target: join(home, folder) }, { kind: "ro", source: join(home, folder), target: join(home, folder), optional: true });
    for (const file of HOST_RUN_FILES) mounts.push({ kind: "ro", source: join(home, file), target: join(home, file), optional: true });
  }
  const dataHidden = !mutate.has("bind-data");
  /** A path is already readable and writable through an earlier line (and not hidden by the data folder's tmpfs). */
  const covered = (path: string) => (ownHome !== null && under(path, ownHome)) || (writable.some((root) => under(path, root)) && !(dataHidden && under(path, dataDir)));

  const cwd = request.cwd ? resolve(request.cwd) : null;
  const ids = cwd ? taskWorkspaceIds(cwd, dataDir) : null;
  const botId = request.botId ?? ids?.botId ?? null;
  const threads = request.botThreads && ids ? ids.botId : null;
  if (threads) rw(join(dataDir, "task-workspaces", threads));
  if (cwd && !covered(cwd)) rw(cwd);
  // A project's conversation starts in its own folder and works on the project's shared files beside it.
  const projectFiles = cwd ? workProjectFilesFor(cwd, dataDir) : null;
  if (projectFiles && !covered(projectFiles)) rw(projectFiles);
  if (botId && ID.test(botId)) {
    const own = join(dataDir, "workspaces", botId);
    if (!covered(own)) rw(own);
  }
  const ownFolders = botId && ID.test(botId) ? [join(dataDir, "workspaces", botId), join(dataDir, "task-workspaces", botId)] : [];
  if (mutate.has("bind-otherws")) {
    rw(join(dataDir, "workspaces"));
    rw(join(dataDir, "task-workspaces"));
  }
  for (const name of PATH_ENV_NAMES) {
    const value = request.env[name];
    // A temp folder stays the box's own private one; anything else the engine writes is put back.
    if (!value || !isAbsolute(value) || covered(resolve(value)) || PRIVATE_INSIDE.some((base) => under(resolve(value), base))) continue;
    if (request.configured && (under(resolve(value), dataDir) || under(dataDir, resolve(value))) && !ownFolders.some((folder) => under(resolve(value), folder))) continue;
    rw(resolve(value));
  }
  for (const path of request.rw ?? []) if (!covered(resolve(path))) rw(resolve(path));
  if (ownHome) {
    for (const file of request.shared ?? []) {
      if (under(resolve(file.target), ownHome)) mounts.push({ kind: "bind", source: resolve(file.source), target: resolve(file.target), optional: true });
    }
  }
  // Another bot's conversations with Claude are not this bot's to read: the folder that holds everyone's is replaced by
  // an empty one, and this bot's own are put back. A bot-less process (the server's own helper) is left as it was.
  // After every read-write line, like the lines for Codex below, so none of them puts everyone's back.
  if (!ownHome && ownFolders.length && !mutate.has("bind-otherws")) {
    const claude = request.env.CLAUDE_CONFIG_DIR && isAbsolute(request.env.CLAUDE_CONFIG_DIR) ? resolve(request.env.CLAUDE_CONFIG_DIR) : join(home, ".claude");
    const projects = join(claude, "projects");
    const mine = ownClaudeTranscripts(projects, ownFolders, cwd, claudeOwnDir(dataDir, botId!));
    if (mine) mounts.push({ kind: "tmpfs", target: projects }, ...mine);
    mounts.push(...ownRecordFolders(claude, CLAUDE_OWN_FOLDERS, claudeOwnDir(dataDir, botId!)), ...ownRecordFolders(join(home, ".gemini"), GEMINI_OWN_FOLDERS, geminiOwnDir(dataDir, botId!)));
  }
  const env: Record<string, string> = {};
  if (!ownHome && botId && ID.test(botId) && !mutate.has("bind-otherws")) {
    const codex = ownCodexStores([join(home, ".codex"), ...(request.env.CODEX_HOME && isAbsolute(request.env.CODEX_HOME) ? [request.env.CODEX_HOME] : [])], codexOwnDir(dataDir, botId));
    if (codex) {
      mounts.push(...codex.mounts);
      rw(codex.sqlite);
      env.CODEX_SQLITE_HOME = codex.sqlite;
    }
  }
  // After every read-write line, so none of them can make an engine another conversation also runs writable.
  for (const root of setup.engineRoots) {
    const engines = resolve(root);
    mounts.push({ kind: mutate.has("engines-rw") ? "bind" : "ro", source: engines, target: engines, optional: true });
  }
  // The person's uploads for this conversation, after every read-write line: readable, but never writable or swappable.
  if (ids) {
    const shown = threads ? join(dataDir, "box-uploads", threads) : boxUploadsDir(dataDir, ids.botId, ids.threadId);
    mounts.push({ kind: "ro", source: shown, target: shown, optional: true });
  }
  const readOnly = new Set<string>();
  const inBotFolder = (path: string) => ["workspaces", "task-workspaces"].some((kind) => {
    const [owner, ...rest] = relative(join(dataDir, kind), path).split(sep);
    return owner !== undefined && ID.test(owner) && !rest.includes("..") && (botId ? owner === botId : true);
  });
  const named = new Set((request.ro ?? []).map((path) => resolve(path)));
  if (botId && ID.test(botId)) named.add(join(dataDir, "bots", botId, "SOUL.md"));
  for (const path of [...(request.ro ?? []), ...argvPaths(request.args), ...(botId && ID.test(botId) ? [join(dataDir, "bots", botId, "SOUL.md")] : [])]) {
    const full = resolve(path);
    if (request.ro?.includes(path)) assertReadOnlySource(full);
    // Security: a command line is not a grant. A path on one that is in the data folder, or holds it, is shown only
    // when the caller named it in `ro`, or when it is in a bot's folder: this box's bot's, or any bot's where the caller
    // gave no bot (a configured server's program lives in the folder of the bot that added it).
    if (!named.has(full) && (under(full, dataDir) || under(dataDir, full)) && !covered(full) && !inBotFolder(full)) continue;
    // Code and the system are already there; a file under HOME or /tmp the command line names is put back read-only.
    if (covered(full) || readOnly.has(full)) continue;
    // Under /opt or /var/lib it is there already, unless it is in the data folder, which is hidden wherever it is kept.
    if (!(dataHidden && under(full, dataDir)) && ["/usr", "/etc", "/opt", "/var/lib", ...setup.codeRoots, ...setup.engineRoots].some((base) => under(full, resolve(base)))) continue;
    readOnly.add(full);
    mounts.push({ kind: "ro", source: full, target: full, optional: true });
  }

  const options = ["--unshare-user", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup-try", "--die-with-parent", "--hostname", BOX_HOSTNAME];
  if (!mutate.has("share-pid")) options.push("--unshare-pid");
  if (setup.seccompFd !== undefined && !mutate.has("no-seccomp")) options.push("--seccomp", String(setup.seccompFd));
  if (net === "isolated") {
    options.push("--unshare-net");
    mounts.push({ kind: "dir", target: IN_BOX_SOCKET_DIR });
    for (const bridge of setup.bridges) mounts.push({ kind: "bind", source: bridge.socket, target: join(IN_BOX_SOCKET_DIR, `${bridge.name}.sock`) });
    if (request.relay) mounts.push({ kind: "bind", source: resolve(request.relay), target: inBoxSocket(RELAY_SOCKET_NAME) });
  }
  if (cwd) options.push("--chdir", cwd);
  return { mounts, options, net, writable, botId, env };
}

/** bubblewrap's argv for the plan (the command follows `--`). */
export function bwrapArgs(plan: BoxPlan): string[] {
  const args: string[] = [];
  for (const mount of plan.mounts) {
    switch (mount.kind) {
      case "ro": assertReadOnlySource(mount.source); args.push(mount.optional ? "--ro-bind-try" : "--ro-bind", mount.source, mount.target); break;
      case "bind": args.push(mount.optional ? "--bind-try" : "--bind", mount.source, mount.target); break;
      case "tmpfs": args.push("--tmpfs", mount.target); break;
      case "proc": args.push("--proc", mount.target); break;
      case "dev": args.push("--dev", mount.target); break;
      case "dir": args.push("--dir", mount.target); break;
      case "symlink": args.push("--symlink", mount.target, mount.link); break;
    }
  }
  args.push(...plan.options);
  return args;
}

/** Whether `path` is visible inside the box, by the plan alone: the last line that covers it decides. */
export function visibleInBox(plan: BoxPlan, path: string): "rw" | "ro" | "none" {
  const full = resolve(path);
  let verdict: "rw" | "ro" | "none" = "none";
  for (const mount of plan.mounts) {
    if (mount.kind === "symlink") continue;
    if (!under(full, mount.target)) continue;
    if (mount.kind === "bind") verdict = "rw";
    else if (mount.kind === "ro") verdict = "ro";
    else verdict = "none";
  }
  return verdict;
}

export function inBoxSocket(name: string): string {
  return join(IN_BOX_SOCKET_DIR, `${name}.sock`);
}
