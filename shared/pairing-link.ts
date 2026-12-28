// The one `perseva://pair` link builder, read by the phone app's scanner (mobile/www/pairing.js). Every value is
// written with encodeURIComponent, so a space is `%20`.

export interface PhonePairingLinkOptions {
  /** The server's own address: a complete http(s) origin. */
  address: string;
  /** The high-entropy one-time credential the scanner redeems. */
  token: string;
  name?: string;
}

/** The `address` value as a bare origin, or null for anything the phone would refuse: credentials, a path, a query
 * or a fragment. */
function linkAddress(address: string): string | null {
  const value = address.trim();
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const parsed = new URL(value);
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * A short-lived handoff from a trusted pairing screen to the phone app. The credential still has to be redeemed;
 * putting it in the link does not create or expose the long-lived device token. Null when a part is malformed, so a
 * caller never prints a link a phone would refuse.
 */
export function phonePairingLink({ address, token, name }: PhonePairingLinkOptions): string | null {
  const dial = linkAddress(address);
  if (!dial || !/^psv_pair_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const fields: Array<[string, string]> = [["address", dial], ["token", token]];
  if (name?.trim()) fields.push(["name", name.trim()]);
  return `perseva://pair?${fields.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`;
}
