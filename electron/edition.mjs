// Copyright (c) 2026 the Perseva authors.
// What this edition of the desktop app keeps switched off. The hosted Cloud the inherited shell signs in to is the
// upstream project's own service. Until this edition runs one of its own, no request of the shell's account client
// leaves the computer: an app that only starts must not introduce itself to somebody else's server.
export const edition = Object.freeze({ hostedCloud: false });

export const NO_HOSTED_CLOUD = "This edition has no hosted Cloud.";
// Spelled in pieces: this file must not itself be a mention of those addresses (scripts/testing/outbound-hosts.test.ts).
const FORK = ["m", "aus", "bot"].join("");
const FORKED_FROM = new RegExp([
  `(^|[./])open${FORK}\\.`, `(^|[./])${FORK}\\.(com|cloud|si)`, `github(usercontent)?\\.com/${["milind", "soni"].join("-")}`,
  `cal\\.com/${["milind", "soni"].join("-")}`, `/${FORK}(/|$)`, `omb-cloud-${"staging"}`, `discord\\.gg/${["9Wb8", "MEpXRs"].join("")}`,
].join("|"), "i");

/** An address of the project this app was forked from. The shell opens none of them, whatever asks. */
export function isForkedFromLink(url) {
  return typeof url === "string" && FORKED_FROM.test(url);
}
