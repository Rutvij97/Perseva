import { localSwitch } from "./local-choice";

export const RUN_CARD_KEY = "omb-show-run-card";

const choice = localSwitch(RUN_CARD_KEY, true);

export const setShowRunCard = choice.set;
export const useShowRunCard = (): boolean => choice.use();
