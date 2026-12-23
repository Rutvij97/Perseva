import { localSwitch } from "./local-choice";

export const AFFILIATE_LINKS_KEY = "omb-affiliate-links";

const choice = localSwitch(AFFILIATE_LINKS_KEY, true);

export const setAffiliateLinks = choice.set;
export const useAffiliateLinks = (): boolean => choice.use(choice.read);
