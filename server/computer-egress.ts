import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { containerRuntimeStatus, sh, type LocalVmTarget } from "./container-computer.ts";

type Run = (args: string[], timeoutMs?: number) => Promise<{ stdout: string }>;

/** Alpine 3.20, by the digest of its list for every processor type. */
const GUARD_BASE = "docker.io/library/alpine@sha256:d9e853e87e55526f6b2917df91a2115c36dd7c696a35be12163d44e6e2a4b6bc";
/** Bump the tag whenever the rules below change: the rules are part of the image. */
export const GUARD_IMAGE = "localhost/perseva/netguard:v1";

/**
 * What a bot's desktop may not call: addresses that are never the public internet. Private ranges, the carrier range,
 * and the link-local range where cloud hosts keep their metadata service. Its own loopback, answers to connections
 * made to it (the screen viewer) and name lookups stay open, and so does every public address.
 */
export const GUARD_RULES = `table inet perseva_guard
delete table inet perseva_guard
table inet perseva_guard {
  chain out {
    type filter hook output priority 0; policy accept;
    oifname "lo" accept
    ct state established,related accept
    meta l4proto { tcp, udp } th dport 53 accept
    ip daddr { 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, 100.64.0.0/10 } reject
    ip6 daddr fc00::/7 reject
  }
}
`;

function guardDockerfile(): string {
  return [
    `FROM ${GUARD_BASE}`,
    "RUN apk add --no-cache nftables",
    `RUN printf '%s\\n' ${GUARD_RULES.trimEnd().split("\n").map((line) => `'${line}'`).join(" ")} > /etc/perseva-guard.nft`,
    'CMD ["nft", "-f", "/etc/perseva-guard.nft"]',
    "",
  ].join("\n");
}

/**
 * Whether desktops on this host are kept off private addresses. On by default for a server install on Linux, where
 * the machine next to the desktop is the server itself; off in the desktop app, where a person may want a bot to open
 * a site running on their own computer or home network. OMB_LOCAL_VM_PRIVATE_NETWORK=block or =allow overrides.
 */
export function guardsPrivateNetwork(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): boolean {
  if (env.OMB_LOCAL_VM_PRIVATE_NETWORK === "block") return true;
  if (env.OMB_LOCAL_VM_PRIVATE_NETWORK === "allow") return false;
  return platform === "linux" && env.OMB_DESKTOP_PARENT !== "1";
}

let building: Promise<void> | null = null;

async function ensureGuardImage(run: Run): Promise<void> {
  if (await run(["image", "inspect", GUARD_IMAGE], 8000).then(() => true, () => false)) return;
  building ??= (async () => {
    const context = await mkdtemp(join(tmpdir(), "perseva-netguard-"));
    try {
      await writeFile(join(context, "Dockerfile"), guardDockerfile(), { mode: 0o600 });
      await run(["build", "--force-rm", "-t", GUARD_IMAGE, context], 5 * 60_000);
    } finally {
      await rm(context, { recursive: true, force: true });
    }
  })().finally(() => { building = null; });
  await building;
}

/**
 * Puts the rules into a running desktop's network from outside it: a helper that shares the desktop's network, holds
 * the one privilege needed, loads the rules and exits. The desktop itself never holds that privilege, so nothing a bot
 * runs inside, as any user, can take the rules out again. They last until the desktop stops (a freeze keeps them), so
 * this runs after every create and start. Answers whether the rules are in; a failure leaves the desktop as it was
 * before this existed and is logged, never thrown: a host whose kernel has no packet filter still gets its desktop.
 */
export async function guardEgress(run: Run, container: string): Promise<boolean> {
  try {
    await ensureGuardImage(run);
    await run([
      "run", "--rm", "--network", `container:${container}`, "--cap-drop", "ALL", "--cap-add", "NET_ADMIN", "--user", "0:0", GUARD_IMAGE,
    ], 60_000);
    return true;
  } catch (error) {
    console.warn(`[computer] could not keep ${container} off private addresses: ${error instanceof Error ? error.message.slice(0, 300) : error}`);
    return false;
  }
}

/** For a desktop found already running when the server starts: it may have been started by a version without the rules. */
export async function guardRunningDesktop(target: LocalVmTarget): Promise<void> {
  if (!guardsPrivateNetwork()) return;
  const runtime = (await containerRuntimeStatus().catch(() => null))?.runtime;
  if (runtime && runtime !== "container") await guardEgress((args, ms) => sh(runtime, args, ms), target.containerName);
}
