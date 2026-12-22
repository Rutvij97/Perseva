// Copyright (c) 2026 the Perseva authors.

/** What is going on in a conversation when something arrives. */
export interface ConversationActivity {
  turnRunning: boolean;
  /** The tool call in flight, if any, and whether the engine can interrupt just that call. */
  runningTool?: { callId: string; interruptible: boolean };
  engineCanSteer: boolean;
  /** Work this conversation handed to teammates that has not finished. */
  delegated: readonly string[];
  /** Background commands this conversation owns. */
  jobs: readonly string[];
}

/** The person's explicit Stop. */
export interface Stop {
  kind: "stop";
  by: "person";
  /** Also stop what the delegated work itself handed on. */
  tree: boolean;
}

export interface StopEffects {
  stopTurn: boolean;
  cancelDelegated: readonly string[];
  cancelJobs: readonly string[];
  tree: boolean;
}
export function onStop(stop: Stop, activity: ConversationActivity): StopEffects {
  return { stopTurn: activity.turnRunning, cancelDelegated: [...activity.delegated], cancelJobs: [...activity.jobs], tree: stop.tree };
}

/** The person pressed Send now on a waiting message. Delegated work and jobs are untouched either way. */
export interface SendNowEffects {
  interruptCallId: string | null;
  /** The step is stopped and rerun with the message first, because the engine cannot interrupt one call. */
  rerunStepWithMessageFirst: boolean;
  /** What the model is told about the step that was cut short. */
  toolResultNote: string | null;
}

export function onSendNow(activity: ConversationActivity, commandStillRunning: boolean): SendNowEffects {
  const tool = activity.runningTool;
  if (!activity.turnRunning || !tool) return { interruptCallId: null, rerunStepWithMessageFirst: false, toolResultNote: null };
  const note = `This step was interrupted because the person sent a message. ${commandStillRunning ? "The command it started is still running; check on it before starting it again." : "Nothing from it is still running."}`;
  return tool.interruptible
    ? { interruptCallId: tool.callId, rerunStepWithMessageFirst: false, toolResultNote: note }
    : { interruptCallId: null, rerunStepWithMessageFirst: true, toolResultNote: note };
}
