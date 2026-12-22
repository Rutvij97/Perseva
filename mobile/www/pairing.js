// Copyright (c) 2026 the Perseva authors.
// Reads what a person scans or types to connect this phone to their server, and decides which address to use.

const TOKEN = /^omb_pair_[A-Za-z0-9_-]{43}$/;
const SIX_DIGITS = /^\d{6}$/;
/** A typed pairing code: letters and digits in groups, as the server shows it. The server decides whether it is right. */
const TYPED_CODE = /^[A-Za-z0-9][A-Za-z0-9 -]{4,30}[A-Za-z0-9]$/;

/** Hosts a phone may reach without TLS: this device, the emulator's host, a private network, a tailnet. */
function privateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1" || host.endsWith(".local") || host.endsWith(".ts.net")) return true;
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts;
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254);
}

/** A server's address as an origin, or null: no sign-in, path, query or fragment, and plain HTTP only where nobody else is on the wire. */
export function serverOrigin(text) {
  const value = String(text ?? "").trim();
  if (!value) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `${privateAddress(value) ? "http" : "https"}://${value}`;
  let parsed;
  try { parsed = new URL(withScheme); } catch { return null; }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  if (parsed.pathname !== "/" && parsed.pathname !== "") return null;
  if (!parsed.hostname || parsed.hostname.split(".").includes("")) return null;
  if (parsed.protocol === "http:" && !privateHost(parsed.hostname)) return null;
  return parsed.origin;
}

function privateAddress(value) {
  try { return privateHost(new URL(`http://${value}`).hostname); } catch { return false; }
}

function decodeEndpoints(encoded) {
  try {
    const padded = encoded.replaceAll("-", "+").replaceAll("_", "/");
    const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const list = JSON.parse(new TextDecoder().decode(bytes));
    return Array.isArray(list) ? list.filter((one) => one && typeof one.url === "string" && Number.isInteger(one.priority)).sort((a, b) => a.priority - b.priority).map((one) => one.url) : [];
  } catch {
    return [];
  }
}

/** The pairing in a scanned or pasted link: where the server is and the one-time code to give it.
 * `problem` is one of: empty, not-a-link, no-address, no-code, computer-link. */
export function readPairingLink(text) {
  const value = String(text ?? "").trim();
  if (!value) return { ok: false, problem: "empty" };

  if (/^perseva:\/\/pair\?/i.test(value)) {
    const fields = new URLSearchParams(value.slice(value.indexOf("?") + 1));
    const token = fields.get("token") ?? "", code = fields.get("code") ?? "";
    const credential = TOKEN.test(token) ? token : SIX_DIGITS.test(code) ? code : null;
    if (!credential) return { ok: false, problem: "no-code" };
    const address = fields.get("address") ?? "";
    const candidates = [address, ...decodeEndpoints(fields.get("endpoints") ?? "")].filter((one) => /^https?:\/\//i.test(one));
    const origins = candidates.map(serverOrigin).filter(Boolean);
    const origin = origins.find((one) => one.startsWith("https://")) ?? origins[0];
    // A computer's phone link names a host and port, not a server's own address: this app opens servers.
    if (!origin) return { ok: false, problem: address ? "computer-link" : "no-address" };
    return { ok: true, origin, code: credential, name: (fields.get("name") ?? "").trim().slice(0, 80) };
  }

  if (/^https?:\/\//i.test(value)) {
    let parsed;
    try { parsed = new URL(value); } catch { return { ok: false, problem: "not-a-link" }; }
    const code = /[#&]code=([^&]+)/.exec(parsed.hash)?.[1];
    const origin = serverOrigin(parsed.origin);
    if (!origin) return { ok: false, problem: "no-address" };
    if (!code) return { ok: false, problem: "no-code" };
    let typed;
    try { typed = decodeURIComponent(code); } catch { return { ok: false, problem: "no-code" }; }
    return { ok: true, origin, code: typed, name: "" };
  }

  return { ok: false, problem: "not-a-link" };
}

/** An address and a code typed by hand. `problem` is one of: no-address, no-code. */
export function readTyped(address, code) {
  const origin = serverOrigin(address);
  if (!origin) return { ok: false, problem: "no-address" };
  const typed = String(code ?? "").trim();
  if (!TOKEN.test(typed) && !TYPED_CODE.test(typed)) return { ok: false, problem: "no-code" };
  return { ok: true, origin, code: typed, name: "" };
}

/** What to call a server on screen when it gave no name of its own. */
export function serverLabel(origin, name) {
  if (name) return name;
  try { return new URL(origin).hostname; } catch { return origin; }
}
