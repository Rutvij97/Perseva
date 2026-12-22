// A self-hosted server cannot replace itself, so this only says whether a newer version exists and how this install is updated.
import { existsSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

import { releaseRepository, releaseSource, serverPackageName, type ReleaseSource } from "../shared/release-source.ts";

const CACHE_MS = 60 * 60_000;
/** How long the last answer stands in when the releases cannot be read: an outage of GitHub is no reason to say nothing. */
const STALE_MS = 24 * 60 * 60_000;
/** After a read that failed, the next one waits this long, so an outage is not asked about on every check. */
const RETRY_MS = 5 * 60_000;

/** "managed" is a hosted server that is updated for its owner; "service" is one deploy/vps/setup.sh installed, which
 * says so in the service's environment (OMB_INSTALL=service). */
export type InstallKind = "desktop" | "managed" | "docker" | "podman" | "service" | "npm" | "git" | "unknown";

/**
 * Where this server reads its releases: the repository its package.json names, or the mirror its environment names
 * (OMB_RELEASE_API and OMB_RELEASE_DOWNLOAD). Null while neither names one, and then nothing is asked of anyone.
 */
export function serverReleaseSource(root: string, env: NodeJS.ProcessEnv = process.env): ReleaseSource | null {
  let repository = "";
  for (const file of [join(root, "package.json"), join(root, "..", "package.json")]) {
    try {
      repository = releaseRepository(Reflect.get(Object(JSON.parse(readFileSync(file, "utf8"))), "repository"));
      break;
    } catch {
      // not this folder's
    }
  }
  return releaseSource(repository, { api: env.OMB_RELEASE_API, download: env.OMB_RELEASE_DOWNLOAD });
}

/**
 * How an owner updates each kind of install, as docs/updating.md gives it. A Docker or Podman install is built from
 * its checkout, so its update is a pull and a rebuild; a package install takes the release's own package by address.
 */
export function updateCommand(install: InstallKind, target?: { version: string; source: ReleaseSource | null }): { command: string; restart: boolean } | undefined {
  switch (install) {
    case "docker": return { command: "git pull && docker compose up -d --build", restart: false };
    case "podman": return { command: "git pull && cd deploy/podman && PODMAN_COMPOSE_PROVIDER=podman-compose podman compose --env-file .env -f compose.yaml up -d --build", restart: false };
    case "service": return { command: "sudo perseva update", restart: false };
    case "npm": return target?.source ? { command: `npm install -g ${target.source.file(target.version, serverPackageName(target.version))}`, restart: true } : undefined;
    case "git": return { command: "git pull && pnpm install", restart: true };
    default: return undefined;
  }
}

export function installKind(input: {
  desktopManaged: boolean;
  managed: boolean;
  service?: boolean;
  serverRoot: string;
  exists?: (path: string) => boolean;
}): InstallKind {
  const exists = input.exists ?? existsSync;
  if (input.desktopManaged) return "desktop";
  if (input.managed) return "managed";
  if (exists("/.dockerenv")) return "docker";
  if (exists("/run/.containerenv")) return "podman";
  if (input.service) return "service";
  if (input.serverRoot.split(sep).includes("node_modules")) return "npm";
  if (exists(join(input.serverRoot, "..", ".git"))) return "git";
  return "unknown";
}

/** Semver order on tags such as "v0.1.92"; a prerelease sorts before its release, and anything unparseable is never an update. */
export function isNewerVersion(latest: string, current: string): boolean {
  const parse = (version: string) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version.trim());
    return match ? { core: match.slice(1, 4).map(Number), pre: match[4]?.split(".") ?? [] } : null;
  };
  const a = parse(latest);
  const b = parse(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a.core[i]! !== b.core[i]!) return a.core[i]! > b.core[i]!;
  }
  if (!a.pre.length || !b.pre.length) return !a.pre.length && b.pre.length > 0;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === undefined || y === undefined) return y === undefined;
    if (x === y) continue;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) > Number(y);
    if (xn !== yn) return yn;
    return x > y;
  }
  return false;
}

export interface UpdateCheck {
  current: string;
  install: InstallKind;
  latest?: string;
  available: boolean;
  releaseUrl?: string;
  command?: string;
  restart?: boolean;
}

/** One cached lookup an hour, shared by every caller. A server with nowhere to read releases from asks nobody. */
export function createUpdateChecker(options: {
  current: string;
  install: InstallKind;
  source: ReleaseSource | null;
  fetch?: typeof fetch;
  now?: () => number;
}) {
  const fetchJson = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const { source } = options;
  let cached: { at: number; result: UpdateCheck } | undefined;
  /** The last answer that was read, kept past the hour for releases that cannot be read for a while. */
  let lastGood: { at: number; result: UpdateCheck } | undefined;
  let inflight: Promise<UpdateCheck> | undefined;
  let failed: { until: number; error: unknown } | undefined;
  const base = (): UpdateCheck => ({
    current: options.current,
    install: options.install,
    available: false,
    ...updateCommand(options.install),
  });

  /** The newest published version: GitHub's "latest" leaves out drafts and pre-releases. */
  async function newest(from: ReleaseSource): Promise<{ version: string; releaseUrl?: string }> {
    const response = await fetchJson(from.latest, {
      headers: { accept: "application/vnd.github+json", "user-agent": "perseva-update-check" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`The release list answered ${response.status}`);
    const release = await response.json() as { tag_name?: unknown; html_url?: unknown };
    if (typeof release.tag_name !== "string" || !/^v?\d+\.\d+\.\d+$/.test(release.tag_name)) throw new Error("The newest release names no version");
    const page = typeof release.html_url === "string" && release.html_url.startsWith("https://") ? release.html_url : from.page;
    return { version: release.tag_name.replace(/^v/, ""), ...(page ? { releaseUrl: page } : {}) };
  }

  return async function check(): Promise<UpdateCheck> {
    if (!source || options.install === "desktop" || options.install === "managed") return base();
    if (cached && now() - cached.at < CACHE_MS) return cached.result;
    if (failed && now() < failed.until) {
      if (lastGood && now() - lastGood.at < STALE_MS) return lastGood.result;
      throw failed.error;
    }
    inflight ??= (async () => {
      try {
        const found = await newest(source);
        const result: UpdateCheck = {
          ...base(),
          latest: found.version,
          available: isNewerVersion(found.version, options.current),
          ...(found.releaseUrl ? { releaseUrl: found.releaseUrl } : {}),
          ...updateCommand(options.install, { version: found.version, source }),
        };
        cached = lastGood = { at: now(), result };
        failed = undefined;
        return result;
      } catch (error) {
        failed = { until: now() + RETRY_MS, error };
        if (lastGood && now() - lastGood.at < STALE_MS) return lastGood.result;
        throw error;
      } finally {
        inflight = undefined;
      }
    })();
    return inflight;
  };
}
