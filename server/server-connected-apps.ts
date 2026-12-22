// A server of one's own registers with the connected-apps service the way the desktop app registers itself
// (electron/managed-composio.mjs), so the two offer the same apps. It keeps the token in a 0600 file in its data folder
// that no backup carries, and hands it to the one managed path (composio.setManagedBrokerAccess). A Composio project
// key the owner saves still wins: composio.connectionMode checks it first.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  ensureManagedComposioCredentials,
  managedComposioAccess,
  managedComposioBrokerOff,
  type ManagedComposioAccess,
  type ManagedComposioCredentials,
} from "../electron/managed-composio.mjs";
import { writeFileAtomic } from "./atomic.ts";
import { managedComposioBrokerUrl } from "../electron/managed-composio.mjs";

/** In the data folder; excluded from backups (workspace-backup-policy.ts), so a restore keeps this server's own. */
export const CONNECTED_APPS_FILE = "connected-apps-installation.json";
/** Between attempts while the server holds no token, each with up to a fifth of jitter; the last one repeats. */
export const CONNECTED_APPS_RETRY_MS: readonly number[] = [30_000, 60_000, 120_000, 300_000, 600_000, 1_800_000];

/** How often a server on its owner's Composio key looks whether the key is still saved; nothing leaves the server. */
const OWN_KEY_CHECK_MS = 60_000;

const TOKEN = /^[0-9a-f]{64}$/;
const storedSchema = z.object({
  version: z.number(),
  brokerUrl: z.string(),
  installationId: z.string().min(1),
  token: z.string().regex(TOKEN),
});

interface Timer { unref?(): unknown }

export interface ConnectedAppsOptions {
  dataDir: string;
  /** Already resolved with managedComposioBrokerUrl. */
  brokerUrl: string;
  /** composio.setManagedBrokerAccess, plus anything that tells clients. */
  apply(access: ManagedComposioAccess | null): void;
  /** Whether the owner's own Composio project key is saved; while it is, nothing is sent to the service. */
  ownKey?: () => boolean;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
  retryDelaysMs?: readonly number[];
  random?: () => number;
  setTimer?: (run: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
}

export interface ConnectedApps {
  /** The attempt in flight or last finished; it never rejects. */
  settled(): Promise<void>;
  stop(): void;
}

type Stored =
  | { kind: "none" }
  | { kind: "held"; credentials: ManagedComposioCredentials }
  /** Present but not this version's, or not readable now: never replaced by a new registration. */
  | { kind: "kept"; why: string };

function readStored(file: string, brokerUrl: string): Stored {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "none" };
    return { kind: "kept", why: `it could not be read (${(error as NodeJS.ErrnoException).code ?? "error"})` };
  }
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return { kind: "none" }; }
  const parsed = storedSchema.safeParse(value);
  if (!parsed.success) {
    const version = (value as { version?: unknown } | null)?.version;
    return typeof version === "number" && version !== 1 ? { kind: "kept", why: `it is version ${version}` } : { kind: "none" };
  }
  if (parsed.data.version !== 1) return { kind: "kept", why: `it is version ${parsed.data.version}` };
  // A token goes only to the service that issued it.
  if (parsed.data.brokerUrl !== brokerUrl) return { kind: "none" };
  return { kind: "held", credentials: { composioBrokerToken: parsed.data.token, composioInstallationId: parsed.data.installationId } };
}

export function startConnectedApps(options: ConnectedAppsOptions): ConnectedApps {
  const file = join(options.dataDir, CONNECTED_APPS_FILE);
  const log = options.log ?? (() => {});
  const delays = options.retryDelaysMs ?? CONNECTED_APPS_RETRY_MS;
  const random = options.random ?? Math.random;
  const setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  let failures = 0;
  let timer: Timer | null = null;
  let stopped = false;
  let applied: string | null | undefined;
  let current: Promise<void> = Promise.resolve();

  const apply = (access: ManagedComposioAccess | null) => {
    const token = access?.token ?? null;
    if (stopped || token === applied) return;
    applied = token;
    try { options.apply(access); } catch (error) {
      log(`connected apps: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const retryAfter = (ms: number) => {
    timer = setTimer(() => { timer = null; current = attempt(); }, ms);
    timer.unref?.();
  };

  const retryLater = () => {
    if (stopped) return;
    const base = delays[Math.min(failures, delays.length - 1)] ?? 1_800_000;
    failures += 1;
    retryAfter(Math.round(base * (1 + 0.2 * random())));
  };

  const attempt = async (): Promise<void> => {
    try {
      if (options.ownKey?.()) {
        if (!stopped) retryAfter(OWN_KEY_CHECK_MS);
        return;
      }
      const stored = readStored(file, options.brokerUrl);
      if (stored.kind === "kept") {
        log(`connected apps: ${CONNECTED_APPS_FILE} is left as it is, since ${stored.why}; trying again later`);
        retryLater();
        return;
      }
      const credentials: ManagedComposioCredentials = stored.kind === "held" ? { ...stored.credentials } : {};
      const held = credentials.composioBrokerToken;
      let saved: string | undefined;
      await ensureManagedComposioCredentials({
        brokerUrl: options.brokerUrl,
        credentials,
        fetchImpl: options.fetchImpl,
        saveCredentials: (next) => {
          writeFileAtomic(file, `${JSON.stringify({
            version: 1, brokerUrl: options.brokerUrl, installationId: next.composioInstallationId, token: next.composioBrokerToken,
          }, null, 2)}\n`, { mode: 0o600 });
          saved = next.composioBrokerToken;
        },
        log: (line) => log(line),
      });
      const token = credentials.composioBrokerToken;
      // An unsaved token would be a different installation after the next restart, its connected accounts left behind.
      const usable = typeof token === "string" && (token === held || token === saved);
      if (held && token !== held && !usable) rmSync(file, { force: true });
      const access = usable ? managedComposioAccess(options.brokerUrl, credentials) : null;
      apply(access);
      if (!usable) retryLater();
      else failures = 0;
    } catch (error) {
      log(`connected apps: ${error instanceof Error ? error.message : String(error)}`);
      retryLater();
    }
  };

  // A token already on the volume serves at once; the check that follows replaces it only if the service refused it.
  const stored = readStored(file, options.brokerUrl);
  apply(stored.kind === "held" ? managedComposioAccess(options.brokerUrl, stored.credentials) : null);
  current = attempt();
  return {
    settled: () => current,
    stop: () => {
      stopped = true;
      if (timer) clearTimer(timer);
      timer = null;
    },
  };
}

let running: ConnectedApps | null = null;
/** The connected-apps service a server registers with: the built server uses the same one as the desktop app; from
 * source (development, tests) only an explicit OMB_COMPOSIO_BROKER_URL. "" for none. */
export const connectedAppsBrokerUrl = (): string => managedComposioBrokerUrl(process.env.OMB_COMPOSIO_BROKER_URL, !import.meta.url.endsWith(".ts"));

/** `server`: this is a server that runs by itself. Inside the desktop app the app registers and hands its access over. */
export function startServerConnectedApps(input: { server: boolean; dataDir: string; apply: ConnectedAppsOptions["apply"]; ownKey?: () => boolean }): void {
  if (!input.server || running) return;
  // A server handed its access in its environment already has an installation: registering another would replace it.
  if (process.env.OMB_COMPOSIO_BROKER_TOKEN?.trim()) return;
  if (managedComposioBrokerOff()) {
    console.log("connected apps: the service is switched off (OMB_COMPOSIO_BROKER)");
    return;
  }
  const configured = process.env.OMB_COMPOSIO_BROKER_URL;
  const brokerUrl = connectedAppsBrokerUrl();
  if (!brokerUrl) {
    if (configured?.trim()) console.warn("connected apps: the service's URL was rejected: HTTPS or a loopback HTTP URL is required");
    return;
  }
  running = startConnectedApps({ dataDir: input.dataDir, brokerUrl, apply: input.apply, ownKey: input.ownKey, log: (line) => console.log(line) });
}

export function stopServerConnectedApps(): void {
  running?.stop();
  running = null;
}
