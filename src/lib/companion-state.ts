export interface CompanionStateMutationEpoch {
  current: number;
}

/** Advanced before and after the IPC call, so snapshots taken before or during a mutation read as stale. */
export const mutateCompanionBridgeState = async <State,>(
  epoch: CompanionStateMutationEpoch,
  mutate: () => Promise<State>,
): Promise<State> => {
  epoch.current += 1;
  try {
    return await mutate();
  } finally {
    epoch.current += 1;
  }
};

/** The same, for a caller that shows a failure itself: null where the change could not be made. */
export const triedCompanionBridgeState = <State,>(epoch: CompanionStateMutationEpoch, mutate: () => Promise<State>): Promise<State | null> =>
  mutateCompanionBridgeState(epoch, mutate).catch(() => null);

export const companionStateRefreshIsCurrent = (
  epoch: CompanionStateMutationEpoch,
  refreshEpoch: number,
): boolean => epoch.current === refreshEpoch;

export const phonePairingManualCodeMode = (
  pairingOpen: boolean,
  pairingLink: string | null,
): "details" | "direct" | "hidden" => {
  if (!pairingOpen) return "hidden";
  return pairingLink ? "details" : "direct";
};
