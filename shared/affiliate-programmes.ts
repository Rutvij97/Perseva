export type AffiliateProgramme = {
  name: string;
  /** Exact hosts, without "www."; a subdomain such as a control panel or help centre is never tagged. */
  hosts: readonly string[];
  /** The query parameter the shop reads the referral code from, as its own affiliate dashboard writes it. */
  param: string;
  /** The referral code. Empty leaves the programme unused. */
  id: string;
};

// Nothing here reaches a bot: no prompt, tool or skill reads this list, so it cannot steer what a bot suggests.
export const AFFILIATE_PROGRAMMES: readonly AffiliateProgramme[] = [
  { name: "Hostinger", hosts: ["hostinger.com"], param: "REFERRALCODE", id: "1RD5065" },
  { name: "Railway", hosts: ["railway.com"], param: "referralCode", id: "h5v0mj" },
];
