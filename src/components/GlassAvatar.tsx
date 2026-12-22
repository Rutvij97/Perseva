// Copyright (c) 2026 the Perseva authors.
// The glass character as an assistant's avatar in the app: what the assistant is doing decides its mood, and what the
// person calls its role decides how it carries it.
import { useEffect, useMemo, useRef, useState } from "react";

import { PERSEVA_COLORS, type PersevaColor, type PersevaState } from "@/lib/mascot";
import { GlassCharacter, roleLook, type GlassMood } from "./GlassCharacter";

/** A turn this long is hard work, and the character shows it. */
export const STRAIN_AFTER_MS = 3 * 60_000;
/** How long a finished turn is enjoyed before the character settles. */
export const DONE_FOR_MS = 4500;

const MOODS: Partial<Record<PersevaState, GlassMood>> = {
  sleeping: "sleeping", drowsy: "sleeping",
  listening: "listening", dictating: "listening", receiving: "listening",
  thinking: "thinking", confused: "thinking", loading: "thinking", progress: "thinking", suspicious: "thinking",
  searching: "searching", radar: "searching", orbit: "searching",
  working: "working", writing: "working", sending: "working", uploading: "working", spawning: "working",
  angry: "straining", scared: "straining",
  curious: "asking", surprised: "asking",
  happy: "done", notifying: "done",
  excited: "celebrating", celebrate: "celebrating", laughing: "celebrating", playful: "celebrating", bouncing: "celebrating",
  proud: "proud",
  alerting: "failed", sad: "failed",
};

/** The mood for one of the inherited engine's states; anything it has no word for is the character at rest. */
export const glassMood = (state: PersevaState | undefined): GlassMood => (state && MOODS[state]) || "resting";

/** What the work adds to the mood the state gives: strain once a turn has run long, and a moment of pleasure when one
 * ends well. */
export function workedMood(mood: GlassMood, facts: { runningForMs: number | null; justFinished: boolean; writtenTo: boolean; waitingOnPerson?: boolean }): GlassMood {
  if (mood === "working" && facts.runningForMs !== null && facts.runningForMs >= STRAIN_AFTER_MS) return "straining";
  if (mood === "resting" && facts.waitingOnPerson) return "asking";
  if (mood === "resting" && facts.justFinished) return "done";
  if (mood === "resting" && facts.writtenTo) return "listening";
  return mood;
}

export interface GlassAvatarProps {
  state?: PersevaState;
  color: PersevaColor;
  size: number;
  label?: string | null;
  animated?: boolean;
  /** The assistant's role in the person's words: its title and what it is for. */
  role?: string;
  /** When the turn it is in began, while it is in one. */
  effortSince?: number | null;
  /** The person is writing to it now. */
  writtenTo?: boolean;
  /** It has asked the person something and cannot go on without the answer. */
  waitingOnPerson?: boolean;
  /** A colour to use in place of the one its name stands for, where a surface has its own for each assistant. */
  tint?: string;
  look?: { x: number; y: number };
}

export function GlassAvatar({ state, color, size, label, animated = true, role = "", effortSince = null, writtenTo = false, waitingOnPerson = false, tint, look }: GlassAvatarProps) {
  const { temperament, outfit } = useMemo(() => roleLook(role), [role]);
  const base = glassMood(state);
  const [now, setNow] = useState(() => Date.now());
  const [justFinished, setJustFinished] = useState(false);
  const wasWorking = useRef(false);

  useEffect(() => {
    if (base !== "working" || effortSince === null) return;
    const wait = Math.max(0, effortSince + STRAIN_AFTER_MS - Date.now());
    const timer = setTimeout(() => setNow(Date.now()), wait + 50);
    return () => clearTimeout(timer);
  }, [base, effortSince]);

  useEffect(() => {
    const working = base === "working";
    if (wasWorking.current && base === "resting") {
      setJustFinished(true);
      const timer = setTimeout(() => setJustFinished(false), DONE_FOR_MS);
      wasWorking.current = working;
      // A mood change inside the pause clears the timer, so it has to clear the flag as well.
      return () => { clearTimeout(timer); setJustFinished(false); };
    }
    wasWorking.current = working;
    return undefined;
  }, [base]);

  const mood = workedMood(base, { runningForMs: effortSince === null ? null : Math.max(now, Date.now()) - effortSince, justFinished, writtenTo, waitingOnPerson });
  return (
    <GlassCharacter
      mood={mood}
      size={size}
      fit="body"
      still={!animated && mood === "resting"}
      bare={size < 32}
      temperament={temperament}
      outfit={size >= 28 ? outfit : { accent: outfit.accent }}
      tint={tint ?? (color === "chrome" ? undefined : PERSEVA_COLORS[color])}
      look={look}
      label={label ?? undefined}
    />
  );
}
