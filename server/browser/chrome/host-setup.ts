// Ported from T3 Code's apps/server/src/preview/PreviewBrowserHost.ts,
// Copyright 2026 T3 Tools Inc., used under the MIT License
// (third_party/t3-code/LICENSE). Modified: plain TypeScript instead of Effect,
// OMB's command and environment names, and an AppArmor profile pinned to one
// exact executable instead of a wildcard path.
//
// OMB never turns Chrome's sandbox off by itself on a host. A host that cannot
// give it one gets the manual setup steps instead, and only an operator's explicit
// OMB_BROWSER_SANDBOX=0 launches without it. The computer container image (also
// run on a VPS) is the exception: it drops capabilities, so its Chrome runs
// without its own sandbox and the container is the isolation boundary.

import { execFile } from "node:child_process";

/** Installs the Linux libraries Chrome needs (as root, once). */
export const LIBRARIES_COMMAND = "sudo perseva browser install --with-deps";
/** There is no command for the sandbox: an administrator allows one root-owned Chrome by hand. */
export const SANDBOX_STEPS = "docs/deploy-vps.md, \"Ubuntu 24.04 browser sandbox\"";

/** What Chrome prints before aborting when it cannot sandbox itself. */
export const NO_SANDBOX_SIGNATURE = "No usable sandbox";

export function sandboxDisabled(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.OMB_BROWSER_SANDBOX === "0";
}
export class BrowserHostError extends Error {
  readonly kind: "sandbox" | "libraries";
  readonly libraries: readonly string[];

  constructor(kind: "sandbox" | "libraries", libraries: readonly string[] = []) {
    super(kind === "sandbox"
      ? `This host blocks the sandbox the browser runs in (AppArmor on Ubuntu 23.10+). An administrator can allow it for one root-owned copy of Chrome, following ${SANDBOX_STEPS}, then try again.`
      : `This host is missing libraries the browser needs (${libraries.join(", ")}). Run \`${LIBRARIES_COMMAND}\` on the host to install them, then try again.`);
    this.name = "BrowserHostError";
    this.kind = kind;
    this.libraries = libraries;
  }
}

const MISSING_LIBRARY = /^\s*(\S+) => not found$/gm;
/** glibc's loader abort, naming the first library it could not load. */
const LOADER_ERROR = /error while loading shared libraries: ([^:\s]+)/;

/** The library glibc's loader names in a failed launch's output, if any. */
export function loaderMissingLibrary(output: string): string | undefined {
  return LOADER_ERROR.exec(output)?.[1];
}

function run(command: string, args: readonly string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, [...args], { timeout: 5_000, encoding: "utf8", windowsHide: true, env }, (_error, stdout, stderr) => resolve(`${stdout ?? ""}${stderr ?? ""}`));
  });
}

/**
 * Shared libraries the loader cannot find, with the environment the browser
 * was launched in. The browser's own `--version` decides whether any are
 * missing; `ldd` only lists them after the loader fails, because it can report
 * libraries a host provides another way (NixOS's nix-ld).
 */
export async function missingLibraries(executable: string, env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
  const loaderError = loaderMissingLibrary(await run(executable, ["--version"], env));
  if (loaderError === undefined) return [];
  const listed = [...(await run("ldd", [executable], env)).matchAll(MISSING_LIBRARY)].map((match) => match[1]!);
  return listed.length > 0 ? listed : [loaderError];
}

/** After a launch fails, the host setup it is missing, or null when neither explains it. */
export async function diagnoseLaunchFailure(input: { executable: string; output: string; platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv }): Promise<BrowserHostError | null> {
  if (input.output.includes(NO_SANDBOX_SIGNATURE)) return new BrowserHostError("sandbox");
  if ((input.platform ?? process.platform) !== "linux") return null;
  const libraries = await missingLibraries(input.executable, input.env);
  return libraries.length ? new BrowserHostError("libraries", libraries) : null;
}
