// Copyright (c) 2026 the Perseva authors.
// What kind of failure a browser call met, said in the failure itself with what to do about it. A model told only that
// something failed tries the same thing again, or stops and reports; told that the site is limiting requests, or that
// the page is not there, it does the sensible next thing. The advice travels with the failure, at the moment it is
// needed, and not in the instructions every turn carries.
import { DriverError } from "./cdp/errors.ts";

export type FailureKind = "auth" | "quota" | "blocked" | "not_found" | "transient";

export const FAILURE_ADVICE: Readonly<Record<FailureKind, string>> = {
  transient: "It may work on a second try: repeat this call once, and if it fails the same way take another route.",
  not_found: "It is not there, so do not retry: check the address, or find it another way (a search, the site's own navigation).",
  blocked: "The site or the network refuses this browser, so do not retry: use another source or route, and say so if only this site will do.",
  quota: "The site is limiting requests, so do not repeat this now: do other parts of the work or use another source, then come back.",
  auth: "It needs a sign-in: ask for it once with request_sign_in, and go on meanwhile with whatever does not need it.",
};

/** The line a failure ends with. */
export const failureNote = (kind: FailureKind): string => `Failure kind: ${kind}. ${FAILURE_ADVICE[kind]}`;

export function kindOfStatus(status: number | null | undefined): FailureKind | null {
  if (typeof status !== "number" || status < 400) return null;
  if (status === 401 || status === 407) return "auth";
  if (status === 403 || status === 451) return "blocked";
  if (status === 404 || status === 410) return "not_found";
  if (status === 429) return "quota";
  if (status === 408 || status === 425 || status >= 500) return "transient";
  return null;
}

const NET_KINDS: ReadonlyArray<[RegExp, FailureKind]> = [
  [/^ERR_NAME_NOT_RESOLVED$/, "not_found"],
  [/^ERR_(BLOCKED_BY_|CERT_|SSL_|INSECURE_RESPONSE|UNSAFE_|TOO_MANY_REDIRECTS)/, "blocked"],
  [/^ERR_(TIMED_OUT|CONNECTION_|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE|EMPTY_RESPONSE|NETWORK_|HTTP2_|QUIC_|SOCKET_|TUNNEL_CONNECTION_FAILED|PROXY_CONNECTION_FAILED)/, "transient"],
];

/** Chrome's own name for a failed navigation, such as ERR_CONNECTION_RESET. */
export function kindOfNetError(name: string): FailureKind | null {
  return NET_KINDS.find(([pattern]) => pattern.test(name))?.[1] ?? null;
}

/** Null for what is not the world's doing: a stale ref, a covered button or a wrong selector already says what to change. */
export function kindOfError(error: unknown): FailureKind | null {
  if (!(error instanceof DriverError)) return null;
  if (error.code === "navigation") return typeof error.detail?.netError === "string" ? kindOfNetError(error.detail.netError) : null;
  // A page that did not start or finish loading in time; a wait whose condition never held is not this.
  if (error.code === "timeout" && error.message.startsWith("The page did not ")) return "transient";
  return null;
}
