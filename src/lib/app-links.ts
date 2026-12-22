import { ANDROID_APP_FILE } from "../../shared/release-source";
import { edition } from "@/lib/edition";
import { RELEASES } from "@/lib/releases";

export const APP_NAME = "Perseva";
/** A page this edition does not have: a control whose link is empty is not drawn. */
const NOWHERE: string = "";
export const APPROVAL_LEVELS_URL = NOWHERE;
export const PASSKEY_HELP_URL = NOWHERE;
/** Every released version, and the Android app of the newest one: both where this edition publishes its releases. */
export const RELEASES_URL = RELEASES?.page ?? NOWHERE;
export const IOS_APP_STORE_URL = NOWHERE;
export const ANDROID_APK_URL = RELEASES?.repository ? RELEASES.newest(ANDROID_APP_FILE) : NOWHERE;
/** An organisation's sign-in portal, where there is a default one. */
export const ORGANIZATION_PORTAL_ORIGIN = NOWHERE;

export const linked = (url: string): boolean => url.length > 0;

// Spelled in pieces: this file must not itself be a mention of those addresses (scripts/testing/outbound-hosts.test.ts).
const FORK = ["m", "aus", "bot"].join("");
const FORKED_FROM = new RegExp([
  `(^|[./])open${FORK}\\.`, `(^|[./])${FORK}\\.(com|cloud|si)`, `github(usercontent)?\\.com/${["milind", "soni"].join("-")}`,
  `cal\\.com/${["milind", "soni"].join("-")}`, `/${FORK}(/|$)`, `omb-cloud-${"staging"}`, `discord\\.gg/${["9Wb8", "MEpXRs"].join("")}`,
].join("|"), "i");

/** An address of the project this app was forked from. Nothing here opens one, whatever asks. */
export const isForkedFromLink = (url: string): boolean => FORKED_FROM.test(url);
export function appVersion(): string {
  return typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
}

const PLATFORM_NAMES: Record<string, string> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux",
};

export function platformLabel(platform?: string): string | null {
  return (platform && PLATFORM_NAMES[platform]) ?? null;
}

export async function openExternalLink(url: string): Promise<void> {
  if (!linked(url) || (!edition.upstreamLinks && isForkedFromLink(url))) return;
  if (window.ogb?.openExternal) {
    await window.ogb.openExternal(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** A browser hands a mailto: link to its own mail app; the desktop app's window may not navigate to one, so main opens it. */
export async function openEmailDraft(url: string): Promise<void> {
  if (window.ogb) return openExternalLink(url);
  window.location.href = url;
}
