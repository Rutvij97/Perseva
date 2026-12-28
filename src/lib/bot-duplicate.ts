// A copy's restrictions go in the request that creates it: a later patch that failed would leave it unrestricted.
import { helperModelAllowed } from "../../shared/wire";
import type { Bot } from "@/state/store";

export type RestrictedSource = Pick<Bot, "visibility" | "toolScope" | "helperModel" | "composio" | "connectorScopes" | "connectorTools" | "browser" | "mcpServers">;

export interface RestrictedCopyRequest {
  /** A copy is its source, not a new bot: the saved New bot defaults (their routines, skills, memory and access) stay out of it. */
  useDefaults: false;
  visibility?: Bot["visibility"];
  settings?: { toolScope?: Bot["toolScope"]; helperModel?: false; composio?: false; browser?: false; mcpServers?: string[] };
}

/** Apps limited to some, or to some of their tools: the list arrives in a second request, so the copy starts with apps off. */
const appsLimited = (source: RestrictedSource): boolean => source.connectorScopes !== undefined || source.connectorTools !== undefined;

export function restrictedCopyRequest(source: RestrictedSource): RestrictedCopyRequest {
  const settings: NonNullable<RestrictedCopyRequest["settings"]> = {
    ...(Object.hasOwn(source, "toolScope") ? { toolScope: source.toolScope } : {}),
    ...(helperModelAllowed(source) ? {} : { helperModel: false as const }),
    ...(source.composio === false || appsLimited(source) ? { composio: false as const } : {}),
    ...(source.browser === false ? { browser: false as const } : {}),
    ...(Array.isArray(source.mcpServers) ? { mcpServers: source.mcpServers } : {}),
  };
  return {
    useDefaults: false,
    ...(source.visibility && source.visibility !== "everyone" ? { visibility: source.visibility } : {}),
    ...(Object.keys(settings).length ? { settings } : {}),
  };
}

/** The source's app limits, PATCHed onto the copy after its profile; null when it has none. Apps come back on only
 * here, with the list beside them: if this request fails, the copy keeps them off. */
export function duplicateBotAccess(source: RestrictedSource): Pick<Bot, "composio" | "connectorScopes" | "connectorTools"> | null {
  if (!appsLimited(source)) return null;
  return {
    ...(source.connectorScopes ? { connectorScopes: source.connectorScopes } : {}),
    ...(source.connectorTools ? { connectorTools: source.connectorTools } : {}),
    ...(source.composio === false ? {} : { composio: true }),
  };
}

/** What a copy takes from its source, PATCHed onto the new bot in one request. A copy of a VPS bot keeps its server. */
export function duplicateBotProfile(source: Bot) {
  return {
    name: `${source.name} copy`,
    title: source.title,
    description: source.description,
    soul: source.soul,
    notifications: source.notifications,
    modelSelection: source.modelSelection,
    computer: source.computer,
    cloudBackend: source.cloudBackend,
    autoStartVps: source.autoStartVps,
    vpsAlias: source.vpsAlias,
    avatarUrl: source.avatarUrl,
    avatarCrop: source.avatarCrop,
    avatarZoom: source.avatarZoom,
    avatarFocusX: source.avatarFocusX,
    avatarFocusY: source.avatarFocusY,
  };
}
