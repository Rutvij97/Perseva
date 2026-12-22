import { useAdvancedMode } from "./interface-mode";
import { localSwitch } from "./local-choice";

export const SHOW_THREADS_KEY = "omb-show-threads";

const choice = localSwitch(SHOW_THREADS_KEY, true);

export const setShowThreads = choice.set;
export const useShowThreadsChoice = (): boolean => choice.use();

export function useShowThreads(): boolean {
  const chosen = useShowThreadsChoice();
  return useAdvancedMode() && chosen;
}
