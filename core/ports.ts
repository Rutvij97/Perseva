// Copyright (c) 2026 the Perseva authors.

/** The only ways the harness reaches the outside world. The server implements them in server/core-host. */

export interface ClockPort {
  now(): number;
}

export interface FsPort {
  /** Null when the file does not exist. */
  readText(path: string): string | null;
  /** The file is the old content or the new content after a crash, never a mix. */
  writeAtomic(path: string, content: string): void;
  /** Adds to the end of the file, creating it when missing. */
  appendText(path: string, content: string): void;
}

export interface EngineUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  /** Absent when the engine reports no cost (a subscription login). */
  cost?: number;
  /** True when the connector reported nothing and the figures are estimates. */
  estimated?: boolean;
}

export interface EngineCapabilities {
  steer: boolean;
  compactOnRequest: boolean;
  confinedTurns: boolean;
  reportsUsage: boolean;
  /** How the harness can replace an engine-owned history with a tidied one. */
  tidy: "send-next" | "cold-point" | "none";
  contextWindowTokens: number;
}
