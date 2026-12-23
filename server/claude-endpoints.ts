// A Claude endpoint the person configures: its own base URL, token and models, in its own instance,
// so the Claude Code on this computer keeps its own sign-in. The token lives in the instance
// environment like every other provider key, and the entry is never read by ~/.claude.
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";

import type { ClaudeEndpointInfo } from "../shared/claude-endpoint.ts";
import { assertSeparateClaudeAccount } from "./claude-accounts.ts";
import { DATA_DIR, persistableInstanceConfigs, type AppConfig } from "./config.ts";
import {
  changesModels, displayName, inheritedCli, keepSavedTiers, modelEnvironment, rawConfig, servedModel, servedModels, tierInfo, tierSchemas,
} from "./claude-instance-models.ts";
import type { InstanceConfig, InstanceConfigMap } from "./contracts.ts";
import { officialModels } from "./agent-endpoint-models.ts";
import { endpointBaseUrl } from "./openai-compat-endpoints.ts";

const model = servedModel("the endpoint");
const token = z.string().trim().min(1).max(4096).refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value), "Token cannot contain control characters");
const baseUrl = z.string().trim().max(2048).refine((value) => endpointBaseUrl(value) !== null, "Enter an http(s) base URL.");

export const claudeEndpointSchema = z.object({
  displayName,
  baseUrl,
  token,
  model: model.optional(),
  ...tierSchemas(model),
}).strict();

export const claudeEndpointUpdateSchema = z.object({
  displayName: displayName.optional(),
  /** Omitted keeps the saved token, unless the address changes. */
  token: token.optional(),
  baseUrl: baseUrl.optional(),
  model: model.optional(),
  ...tierSchemas(model),
}).strict().refine((value) => Object.keys(value).length > 0, "No settings supplied");

type EndpointFields = z.infer<typeof claudeEndpointUpdateSchema>;

/** A Claude instance the person pointed at another host, rather than a named Claude account or Bedrock. */
export function isClaudeEndpoint(entry: InstanceConfig | undefined): boolean {
  return entry?.driver === "claudeAgent" && Array.isArray(rawConfig(entry).endpointModels) && rawConfig(entry).bedrock !== true;
}

export type { ClaudeEndpointInfo };

/** What the settings UI may know about an endpoint: where it points and which models, never the token. */
export function claudeEndpointInfo(entry: InstanceConfig): ClaudeEndpointInfo {
  const config = rawConfig(entry);
  const environment = entry.environment ?? {};
  return {
    baseUrl: environment.ANTHROPIC_BASE_URL ?? "",
    models: Array.isArray(config.endpointModels) ? [...config.endpointModels] : [],
    tokenSaved: Boolean(environment.ANTHROPIC_AUTH_TOKEN || environment.ANTHROPIC_API_KEY),
    ...tierInfo(environment),
  };
}

/** Adds each endpoint's address and models to the engine list; the token stays on the server. */
export function withClaudeEndpointInfo(described: unknown, configs: InstanceConfigMap): unknown {
  if (!Array.isArray(described)) return described;
  return described.map((instance: { instanceId?: string }) => {
    const entry = instance.instanceId ? configs[instance.instanceId] : undefined;
    return entry && isClaudeEndpoint(entry)
      ? { ...instance, url: claudeEndpointInfo(entry).baseUrl, claudeEndpoint: claudeEndpointInfo(entry) }
      : instance;
  });
}

function endpointEnvironment(url: string, secret: string, fields: EndpointFields): Record<string, string> {
  const address = endpointBaseUrl(url);
  if (!address) throw Object.assign(new Error("Enter an http(s) base URL."), { status: 400 });
  return {
    ANTHROPIC_BASE_URL: address,
    ...(address === "https://api.anthropic.com" ? {} : { ANTHROPIC_AUTH_TOKEN: secret }),
    // Claude Code's own auth probe and a turn both need a key they recognize; the endpoint's token is that key.
    ANTHROPIC_API_KEY: secret,
    ...modelEnvironment(fields),
  };
}

export function newClaudeEndpoint(cfg: AppConfig, body: z.infer<typeof claudeEndpointSchema>) {
  const instances = persistableInstanceConfigs(cfg);
  const instanceId = `claude-${randomUUID()}`;
  const cli = inheritedCli(instances, (entry) => isClaudeEndpoint(entry) || rawConfig(entry).bedrock === true);
  const entry: InstanceConfig = {
    driver: "claudeAgent",
    displayName: body.displayName,
    // Its own credential: the sign-in state of this Claude instance must not gate it.
    access: "custom",
    config: {
      ...(cli ? { cli } : {}),
      configDir: join(DATA_DIR, "providers", instanceId),
      requireApiKey: true,
      endpointModels: body.model ? servedModels(body) : officialModels(false),
    },
    environment: endpointEnvironment(body.baseUrl, body.token, body),
  };
  assertSeparateClaudeAccount(instances, instanceId, entry);
  instances[instanceId] = entry;
  return { instanceId, instances };
}

/** Changes the endpoint in place; the token is replaced only when one is given. */
export function updateClaudeEndpoint(cfg: AppConfig, instanceId: string, body: EndpointFields) {
  const instances = persistableInstanceConfigs(cfg);
  const entry = instances[instanceId];
  if (!entry) throw Object.assign(new Error("unknown instance"), { status: 404 });
  if (!isClaudeEndpoint(entry)) throw Object.assign(new Error("This Claude instance is not a custom endpoint."), { status: 400 });
  const saved = claudeEndpointInfo(entry);
  if (!saved.baseUrl || !saved.models.length) throw Object.assign(new Error("This endpoint is missing its address or model. Remove it and add it again."), { status: 409 });
  const address = body.baseUrl === undefined ? saved.baseUrl : endpointBaseUrl(body.baseUrl);
  if (!address) throw Object.assign(new Error("Enter an http(s) base URL."), { status: 400 });
  // A saved token belongs to the address it was entered for.
  if (body.token === undefined && address !== endpointBaseUrl(saved.baseUrl)) throw Object.assign(new Error("Enter the endpoint's token again for the new address."), { status: 400 });
  const fields: EndpointFields = { baseUrl: address, model: body.model ?? entry.environment?.ANTHROPIC_MODEL };
  if (body.displayName !== undefined) fields.displayName = body.displayName;
  keepSavedTiers(fields, body, entry);
  const secret = body.token ?? entry.environment?.ANTHROPIC_AUTH_TOKEN ?? entry.environment?.ANTHROPIC_API_KEY;
  if (!secret) throw Object.assign(new Error("Enter the endpoint's token."), { status: 400 });
  instances[instanceId] = {
    ...entry,
    ...(fields.displayName ? { displayName: fields.displayName } : {}),
    environment: endpointEnvironment(address, secret, fields),
    config: { ...rawConfig(entry), endpointModels: fields.model && changesModels(body) ? servedModels(fields) : saved.models },
  };
  return { instances };
}
