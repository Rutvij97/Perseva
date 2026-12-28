// Copyright (c) 2026 the Perseva authors.
import type { ClockPort, EngineUsage, FsPort } from "../ports.ts";

export const PURPOSES = [
  "person_turn", "goal_continuation", "promise_nudge", "job_wake", "tools_arrived", "delegated", "routine", "client_turn", "compaction",
  "memory_capture", "memory_upkeep", "skill_review", "soul_reflection", "keep_warm", "ask_memory",
] as const;
export type Purpose = (typeof PURPOSES)[number];
export type UsageClass = "foreground" | "work" | "background";

const BACKGROUND = new Set<Purpose>(["memory_capture", "memory_upkeep", "skill_review", "soul_reflection", "keep_warm", "ask_memory"]);

export function classOf(purpose: Purpose): UsageClass {
  if (purpose === "person_turn") return "foreground";
  return BACKGROUND.has(purpose) ? "background" : "work";
}

/** What a call counts toward a cap: cached input is billed at about a tenth, so it counts a tenth. */
export function capUnits(usage: EngineUsage): number {
  const fresh = Math.max(0, usage.inputTokens - usage.cachedInputTokens);
  return Math.round(fresh + usage.cachedInputTokens * 0.1 + usage.outputTokens);
}

export interface ClassCaps {
  work: number;
  background: number;
}

export interface GovernorCaps {
  /** Cap units per day for the whole install. */
  install: ClassCaps;
  /** Per-bot caps; a bot with none gets `defaultBotShare` of the install's. */
  bots?: Record<string, ClassCaps>;
  defaultBotShare?: number;
  /** Cap units per day for client turns in one conversation. */
  clientRooms?: Record<string, number>;
  defaultClientRoom?: number;
}

export const SUBSCRIPTION_BACKGROUND_STOP = 0.7;
export const SUBSCRIPTION_WORK_STOP = 0.9;
export const LIMIT_PAUSE_MS = 15 * 60_000;
export const LIMIT_PAUSE_MAX_MS = 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

export interface AdmissionRequest {
  purpose: Purpose;
  botId: string;
  conversationId: string;
  /** How much of the provider's allowance is used in its current window, when the engine reports it. */
  allowanceUsed?: number;
}

export interface AdmissionToken {
  readonly id: number;
  readonly purpose: Purpose;
  readonly botId: string;
  readonly conversationId: string;
}

export type StopReason = "install-cap" | "bot-cap" | "client-room-cap" | "allowance" | "limit-pause";

export type Admission =
  | { kind: "go"; token: AdmissionToken }
  | { kind: "wait"; until: number; reason: StopReason; detail: string }
  | { kind: "stop"; reason: StopReason; detail: string };

export interface UsageRecord extends EngineUsage {
  at: number;
  purpose: Purpose;
  botId: string;
  conversationId: string;
  engine: string;
  model: string;
  units: number;
}

export interface UsageStatus {
  dayStart: number;
  install: Record<UsageClass, number>;
  caps: ClassCaps;
  bots: Record<string, Record<UsageClass, number>>;
  backgroundPausedUntil: number | null;
  estimated: boolean;
}

export interface Governor {
  admit(request: AdmissionRequest): Admission;
  /** A call already under way that this governor did not start: no cap can refuse it now, and what it uses is counted. */
  observe(request: AdmissionRequest): AdmissionToken;
  /** Records what an admitted call used. A token can be recorded against once. */
  record(token: AdmissionToken, usage: EngineUsage, engine: { name: string; model: string }): UsageRecord;
  /** An admitted call that never ran gives its admission back. */
  cancel(token: AdmissionToken): void;
  /** A provider rate or usage limit error on any call. */
  noteLimitError(): void;
  status(): UsageStatus;
}

export interface GovernorDeps {
  fs: FsPort;
  clock: ClockPort;
  /** Folder for one ledger file per day. */
  dir: string;
  caps: () => GovernorCaps;
  /** Minutes east of UTC where the owner's day starts at midnight. */
  dayOffsetMinutes?: number;
}

const zero = (): Record<UsageClass, number> => ({ foreground: 0, work: 0, background: 0 });

export function dayStartOf(now: number, offsetMinutes = 0): number {
  const shifted = now + offsetMinutes * 60_000;
  return shifted - (((shifted % DAY_MS) + DAY_MS) % DAY_MS) - offsetMinutes * 60_000;
}

function ledgerPath(dir: string, dayStart: number, offsetMinutes: number): string {
  return `${dir}/${new Date(dayStart + offsetMinutes * 60_000).toISOString().slice(0, 10)}.ndjson`;
}

interface DayTotals {
  dayStart: number;
  install: Record<UsageClass, number>;
  bots: Map<string, Record<UsageClass, number>>;
  clientRooms: Map<string, number>;
  estimated: boolean;
}

function addTo(totals: DayTotals, record: UsageRecord): void {
  const kind = classOf(record.purpose);
  totals.install[kind] += record.units;
  const bot = totals.bots.get(record.botId) ?? zero();
  bot[kind] += record.units;
  totals.bots.set(record.botId, bot);
  if (record.purpose === "client_turn") totals.clientRooms.set(record.conversationId, (totals.clientRooms.get(record.conversationId) ?? 0) + record.units);
  if (record.estimated) totals.estimated = true;
}

function loadDay(fs: FsPort, path: string, dayStart: number): DayTotals {
  const totals: DayTotals = { dayStart, install: zero(), bots: new Map(), clientRooms: new Map(), estimated: false };
  for (const line of (fs.readText(path) ?? "").split("\n")) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line) as Partial<UsageRecord> | null;
      // A line that parses but is not a record would turn the day's total into not-a-number, and no cap would bind.
      if (!record || typeof record.units !== "number" || !Number.isFinite(record.units) || record.units < 0 || typeof record.purpose !== "string" || typeof record.botId !== "string" || typeof record.conversationId !== "string") continue;
      addTo(totals, record as UsageRecord);
    } catch {
      // One unreadable line loses one call's count, never the day's ledger.
    }
  }
  return totals;
}

export function createGovernor(deps: GovernorDeps): Governor {
  const { fs, clock, dir } = deps;
  const offset = deps.dayOffsetMinutes ?? 0;
  let totals = loadDay(fs, ledgerPath(dir, dayStartOf(clock.now(), offset), offset), dayStartOf(clock.now(), offset));
  const live = new Map<number, AdmissionToken>();
  let nextId = 1;
  let pausedUntil: number | null = null;
  let pauseMs = LIMIT_PAUSE_MS;

  const today = (): DayTotals => {
    const start = dayStartOf(clock.now(), offset);
    if (start !== totals.dayStart) totals = loadDay(fs, ledgerPath(dir, start, offset), start);
    return totals;
  };
  const tomorrow = () => today().dayStart + DAY_MS;

  const botCaps = (botId: string): ClassCaps => {
    const caps = deps.caps();
    const own = caps.bots?.[botId];
    if (own) return own;
    const share = caps.defaultBotShare ?? 1;
    return { work: caps.install.work * share, background: caps.install.background * share };
  };

  function refusal(request: AdmissionRequest, kind: "work" | "background"): Admission | null {
    const day = today();
    const caps = deps.caps();
    const now = clock.now();
    if (kind === "background" && pausedUntil !== null && now < pausedUntil) {
      return { kind: "wait", until: pausedUntil, reason: "limit-pause", detail: "Background work is paused after a provider limit error." };
    }
    const stopAt = kind === "background" ? SUBSCRIPTION_BACKGROUND_STOP : SUBSCRIPTION_WORK_STOP;
    if (request.allowanceUsed !== undefined && request.allowanceUsed >= stopAt) {
      return { kind: "stop", reason: "allowance", detail: `The provider allowance is ${Math.round(request.allowanceUsed * 100)}% used; ${kind} work stops at ${stopAt * 100}%.` };
    }
    if (request.purpose === "client_turn") {
      const cap = caps.clientRooms?.[request.conversationId] ?? caps.defaultClientRoom;
      if (cap !== undefined && (day.clientRooms.get(request.conversationId) ?? 0) >= cap) {
        return { kind: "wait", until: tomorrow(), reason: "client-room-cap", detail: "This room's daily budget is reached." };
      }
    }
    if (day.install[kind] >= caps.install[kind]) {
      return { kind: "wait", until: tomorrow(), reason: "install-cap", detail: `The daily ${kind} budget is reached.` };
    }
    if ((day.bots.get(request.botId) ?? zero())[kind] >= botCaps(request.botId)[kind]) {
      return { kind: "wait", until: tomorrow(), reason: "bot-cap", detail: `This bot's daily ${kind} budget is reached.` };
    }
    return null;
  }

  function issue(request: AdmissionRequest): AdmissionToken {
    const token: AdmissionToken = Object.freeze({ id: nextId++, purpose: request.purpose, botId: request.botId, conversationId: request.conversationId });
    live.set(token.id, token);
    return token;
  }

  return {
    admit(request) {
      const kind = classOf(request.purpose);
      const refused = kind === "foreground" ? null : refusal(request, kind);
      if (refused) return refused;
      return { kind: "go", token: issue(request) };
    },
    observe: issue,
    record(token, usage, engine) {
      if (live.get(token.id) !== token) throw new Error("this admission was already used or never given");
      const day = today();
      const record: UsageRecord = {
        ...usage, at: clock.now(), purpose: token.purpose, botId: token.botId, conversationId: token.conversationId,
        engine: engine.name, model: engine.model, units: capUnits(usage),
      };
      fs.appendText(ledgerPath(dir, day.dayStart, offset), JSON.stringify(record) + "\n");
      live.delete(token.id);
      addTo(day, record);
      if (classOf(token.purpose) === "background") pauseMs = LIMIT_PAUSE_MS;
      return record;
    },
    cancel(token) {
      live.delete(token.id);
    },
    noteLimitError() {
      const now = clock.now();
      if (pausedUntil !== null && now < pausedUntil) pauseMs = Math.min(LIMIT_PAUSE_MAX_MS, pauseMs * 2);
      pausedUntil = now + pauseMs;
    },
    status() {
      const day = today();
      const now = clock.now();
      return {
        dayStart: day.dayStart,
        install: { ...day.install },
        caps: { ...deps.caps().install },
        bots: Object.fromEntries([...day.bots].map(([id, used]) => [id, { ...used }])),
        backgroundPausedUntil: pausedUntil !== null && now < pausedUntil ? pausedUntil : null,
        estimated: day.estimated,
      };
    },
  };
}
