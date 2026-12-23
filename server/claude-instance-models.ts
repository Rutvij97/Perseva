import { z } from "zod";

import type { InstanceConfig, InstanceConfigMap } from "./contracts.ts";
import { CLAUDE_MODEL_ID } from "./drivers/claude-model-extras.ts";

export const displayName = z.string().trim().min(1).max(80).refine((value) => !/\p{Cc}/u.test(value), "Name cannot contain control characters");

/** `host` completes "the model id … serves". */
export const servedModel = (host: string) => z.string().trim().max(160).regex(CLAUDE_MODEL_ID, `Use the model id ${host} serves.`)
  .refine((value) => value !== "default", `Claude Code reserves \`default\`; use the model id ${host} serves.`);

const TIERS = [
  ["opusModel", "ANTHROPIC_DEFAULT_OPUS_MODEL"],
  ["sonnetModel", "ANTHROPIC_DEFAULT_SONNET_MODEL"],
  ["haikuModel", "ANTHROPIC_DEFAULT_HAIKU_MODEL"],
  ["smallFastModel", "ANTHROPIC_SMALL_FAST_MODEL"],
] as const;

type TierField = (typeof TIERS)[number][0];
export type ModelFields = { model?: string } & Partial<Record<TierField, string>>;

export function tierSchemas(model: ReturnType<typeof servedModel>) {
  const tier = z.union([model, z.literal("")]).optional();
  return { opusModel: tier, sonnetModel: tier, haikuModel: tier, smallFastModel: tier };
}

export function rawConfig(entry: InstanceConfig): Record<string, unknown> {
  return entry.config && typeof entry.config === "object" && !Array.isArray(entry.config)
    ? entry.config as Record<string, unknown> : {};
}

export function tierInfo(environment: Record<string, string | undefined>): Record<TierField, string> {
  return {
    opusModel: environment.ANTHROPIC_DEFAULT_OPUS_MODEL ?? "",
    sonnetModel: environment.ANTHROPIC_DEFAULT_SONNET_MODEL ?? "",
    haikuModel: environment.ANTHROPIC_DEFAULT_HAIKU_MODEL ?? "",
    smallFastModel: environment.ANTHROPIC_SMALL_FAST_MODEL ?? "",
  };
}

export function modelEnvironment(fields: ModelFields): Record<string, string> {
  const environment: Record<string, string> = fields.model ? { ANTHROPIC_MODEL: fields.model.trim() } : {};
  for (const [field, key] of TIERS) {
    const value = fields[field]?.trim();
    if (value) environment[key] = value;
  }
  return environment;
}

export function servedModels(fields: ModelFields): string[] {
  const tiers = TIERS.map(([field]) => fields[field]?.trim() ?? "").filter(Boolean);
  return [...new Set([(fields.model ?? "").trim(), ...tiers].filter(Boolean))];
}

/** The installed binary, not another account's environment: an instance `hasNoLogin` names has no login of its own. */
export function inheritedCli(instances: InstanceConfigMap, hasNoLogin: (entry: InstanceConfig) => boolean): string | undefined {
  for (const entry of Object.values(instances)) {
    if (entry.driver !== "claudeAgent" || hasNoLogin(entry)) continue;
    const cli = rawConfig(entry).cli;
    if (typeof cli === "string" && cli) return cli;
  }
  return undefined;
}

export function keepSavedTiers(fields: ModelFields, body: ModelFields, entry: InstanceConfig): void {
  for (const [field, key] of TIERS) {
    const value = body[field] !== undefined ? body[field] : entry.environment?.[key];
    if (value !== undefined) fields[field] = value;
  }
}

export const changesModels = (body: ModelFields): boolean => body.model !== undefined || TIERS.some(([field]) => body[field] !== undefined);
