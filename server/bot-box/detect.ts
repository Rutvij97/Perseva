// Whether this machine can run the bot box, decided once at boot: on by default on a Cloud home, off everywhere else
// unless OMB_BOT_BOX=1, and never on without a working unprivileged bubblewrap (a kernel that refuses user namespaces,
// or an image without bwrap, reports `off` with its reason rather than running turns unboxed by surprise: the report
// says so, and the Admin shows it).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";

export type BoxKind = "bwrap" | "gvisor" | "user" | "off";

export interface BoxDetection {
  box: BoxKind;
  /** Why the box is off, as a fixed code; never free text from a tool. */
  reason: "switched-off" | "not-linux" | "no-bwrap" | "userns-refused" | "not-cloud" | null;
  /** The found tools, when the box is on. */
  tools: { bwrap: string; socat: string | null } | null;
}

export interface DetectInput {
  env: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  /** Runs bwrap once with a harmless command; true when the box works. */
  probe?: (bwrap: string) => boolean;
  which?: (name: string) => string | null;
}

/** A Cloud home (`home`, or the Team Cloud role `team`) boxes turns unless told not to. */
export function cloudRole(env: Record<string, string | undefined>): boolean {
  return env.OMB_CLOUD_ROLE === "home" || env.OMB_CLOUD_ROLE === "team";
}

/** `OMB_BOT_BOX`: unset (Cloud homes on, others off), 0/off, 1/on/bwrap. */
export function boxWanted(env: Record<string, string | undefined>): "on" | "off" | "default" {
  const raw = (env.OMB_BOT_BOX ?? "").trim().toLowerCase();
  if (raw === "0" || raw === "off" || raw === "false" || raw === "no") return "off";
  if (raw === "1" || raw === "on" || raw === "bwrap" || raw === "true" || raw === "yes") return "on";
  return "default";
}

export function whichOnPath(name: string, env: Record<string, string | undefined> = process.env): string | null {
  for (const dir of (env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** Whether this process hands a capability on to whatever it starts (Linux's ambient set). A service that serves a
 * domain does: it holds the right to bind ports 80 and 443 for its web front (server/service-unit.ts). */
export function handsOnCapabilities(status: () => string = () => readFileSync("/proc/self/status", "utf8")): boolean {
  try {
    const ambient = /^CapAmb:\s*([0-9a-f]+)\s*$/im.exec(status());
    return ambient !== null && BigInt(`0x${ambient[1]}`) !== 0n;
  } catch {
    return false;
  }
}

let handsOn: boolean | undefined;

/**
 * The command line that starts bubblewrap from this process. Security invariant: bubblewrap refuses to start with any
 * capability it was handed, so on a server that holds one the box would be off for every bot. There bubblewrap is
 * started through setpriv with every handed-on capability dropped: the box works, and nothing in it inherits the
 * server's right to bind ports.
 */
export function bwrapStart(bwrap: string, hands: boolean = (handsOn ??= handsOnCapabilities()), setpriv: string | null = whichOnPath("setpriv")): string[] {
  return hands && setpriv ? [setpriv, "--ambient-caps=-all", "--inh-caps=-all", "--", bwrap] : [bwrap];
}

/** bubblewrap with the namespaces the box uses, running /bin/true: the one thing Fly's kernel must allow. */
export function probeBwrap(bwrap: string): boolean {
  try {
    const [command, ...lead] = bwrapStart(bwrap);
    const result = spawnSync(command!, [
      ...lead,
      "--unshare-user", "--unshare-pid", "--unshare-net", "--unshare-ipc", "--unshare-uts", "--die-with-parent",
      "--ro-bind", "/usr", "/usr", "--symlink", "usr/bin", "/bin", "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
      "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "/bin/true",
    ], { timeout: 5_000, stdio: "ignore" });
    return result.status === 0;
  } catch {
    return false;
  }
}

export function detectBox(input: DetectInput): BoxDetection {
  const wanted = boxWanted(input.env);
  if (wanted === "off") return { box: "off", reason: "switched-off", tools: null };
  if (wanted === "default" && !cloudRole(input.env)) return { box: "off", reason: "not-cloud", tools: null };
  if ((input.platform ?? process.platform) !== "linux") return { box: "off", reason: "not-linux", tools: null };
  const which = input.which ?? ((name) => whichOnPath(name, input.env));
  const bwrap = which("bwrap");
  if (!bwrap) return { box: "off", reason: "no-bwrap", tools: null };
  if (!(input.probe ?? probeBwrap)(bwrap)) return { box: "off", reason: "userns-refused", tools: null };
  return { box: "bwrap", reason: null, tools: { bwrap, socat: which("socat") } };
}
