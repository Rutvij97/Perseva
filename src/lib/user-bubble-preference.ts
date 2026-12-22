import { localSwitch } from "./local-choice";

export const USER_BUBBLE_COLOR_KEY = "omb-color-user-bubbles";

const choice = localSwitch(USER_BUBBLE_COLOR_KEY, true);

export const readColorUserBubbles = choice.read;
export const setColorUserBubbles = choice.set;
export const useColorUserBubbles = (): boolean => choice.use(choice.read);
