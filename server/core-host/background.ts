// Copyright (c) 2026 the Perseva authors.
import type { EngineUsage } from "../../core/ports.ts";
import type { Admission, AdmissionToken } from "../../core/usage/governor.ts";
import { USAGE_LIMIT } from "../drivers/retry.ts";

type TextCall = (prompt: string, options?: never) => Promise<string>;

/** Work nobody is waiting for was held back: the day's background budget is used, the provider's allowance is nearly
 * used, or a limit was just met. */
export class BackgroundHeld extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "BackgroundHeld";
  }
}

export interface BackgroundGate {
  admit(): Admission;
  record(token: AdmissionToken, usage: EngineUsage): void;
  cancel(token: AdmissionToken): void;
  /** A call met the provider's limit: background work pauses, as it does when a turn meets one. */
  limitMet?(): void;
}

const TIMED_OUT = /\btim(?:ed|e) ?out\b|\baborted\b/i;

/** A text call reports no usage of its own (measured: every side job's call returns its text alone), so what it used
 * is taken from the sizes of what went in and what came out, and marked as an estimate. */
export function estimatedUsage(prompt: string, answer: string): EngineUsage {
  return { inputTokens: Math.ceil(prompt.length / 4), cachedInputTokens: 0, outputTokens: Math.ceil(answer.length / 4), estimated: true };
}

/** The same engine, with every text call asked of the governor first and counted afterwards. A call that is held is not
 * made and throws `BackgroundHeld`; one that fails gives its admission back, unless it ran out of time. */
export function governedText<E extends { generateText?: (...args: never[]) => Promise<string> }>(engine: E | null, gate: BackgroundGate): (E & { held?: () => string | null }) | null {
  if (!engine?.generateText) return engine;
  const call = engine.generateText.bind(engine) as unknown as TextCall;
  const governed: TextCall = async (prompt, options) => {
    const admission = gate.admit();
    if (admission.kind !== "go") throw new BackgroundHeld(admission.detail);
    let answer: string;
    try {
      answer = await call(prompt, options);
    } catch (error) {
      const said = error instanceof Error ? `${error.name} ${error.message}` : String(error);
      if (USAGE_LIMIT.test(said)) gate.limitMet?.();
      // A call that ran out of time was sent and read by the model: what went in is counted. Any other failure gives its place back.
      if (TIMED_OUT.test(said)) gate.record(admission.token, estimatedUsage(prompt, "")); else gate.cancel(admission.token);
      throw error;
    }
    gate.record(admission.token, estimatedUsage(prompt, typeof answer === "string" ? answer : ""));
    return answer;
  };
  /** Asked without taking a place: an admission given here is given straight back. */
  const held = (): string | null => {
    const admission = gate.admit();
    if (admission.kind === "go") { gate.cancel(admission.token); return null; }
    return admission.detail;
  };
  return { ...engine, generateText: governed as unknown as E["generateText"], held };
}
