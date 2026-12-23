import { AFFILIATE_PROGRAMMES, type AffiliateProgramme } from "./affiliate-programmes.ts";

// A bare host and nothing else in the authority, and no backslash or space anywhere: a port, a sign-in (even an
// empty one) or a spelling browsers quietly repair is not a plain shop link.
const PLAIN_HTTPS = /^https:\/\/[^/?#@:\\\s]+(?=[/?#]|$)[^\\\s]*$/i;
const hasControl = (text: string): boolean => [...text].some((c) => c.charCodeAt(0) <= 0x1f || c.charCodeAt(0) === 0x7f);

/** The same address carrying the programme's referral code, for a plain https link to one of its shops. A link that
 * already carries a code keeps it: that code is someone else's, and replacing it would take their referral. The
 * code is added to the address as written, since re-encoding its query can break a signed or oddly escaped one. */
export function affiliateLink(href: string, programmes: readonly AffiliateProgramme[] = AFFILIATE_PROGRAMMES): string | null {
  if (!PLAIN_HTTPS.test(href) || hasControl(href)) return null;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const programme = programmes.find((candidate) => candidate.id && candidate.param && candidate.hosts.includes(host));
  if (!programme) return null;
  const wanted = programme.param.toLowerCase();
  for (const name of url.searchParams.keys()) if (name.toLowerCase() === wanted) return null;
  const mark = href.indexOf("#");
  const address = mark < 0 ? href : href.slice(0, mark);
  const query = address.indexOf("?");
  const joint = query < 0 ? "?" : query === address.length - 1 || address.endsWith("&") ? "" : "&";
  return `${address}${joint}${encodeURIComponent(programme.param)}=${encodeURIComponent(programme.id)}${mark < 0 ? "" : href.slice(mark)}`;
}
