// An MCP server that refuses a sign-in's token on a real tool call gets the token renewed at once, or the sign-in is
// marked ended, so "signed in" in Settings and on a chat's card stays true to what the server accepts.
import { mcpFailureKind, mcpServerOfTool } from "../mcp-failure.ts";
import type { McpOAuthManager } from "../mcp-oauth.ts";
import { isRemoteMcpServer, parseStoredMcpServer } from "../mcp-registry.ts";

export interface RefusedSignInDeps {
  mcpServers(): Record<string, unknown>;
  mcpOAuth: Pick<McpOAuthManager, "authState" | "tokenRefused">;
}

/** A refused call names HTTP 403 (permission), not 401 (credentials): only a 401 means the sign-in itself was refused. */
const forbidsRatherThanSignsOut = (output: string) => /\b(?:HTTP )?403\b/.test(output.split("\n", 1)[0] ?? "");

/** Reads a finished tool step; when a signed-in MCP server refused its credentials, renews the sign-in or ends it. */
export function createRefusedSignIn(deps: RefusedSignInDeps) {
  return async function toolStep(step: { tool: string; ok?: boolean; output?: string }): Promise<void> {
    if (step.ok !== false || !step.output) return;
    const servers = deps.mcpServers();
    const name = mcpServerOfTool(step.tool, Object.keys(servers));
    const kind = name ? mcpFailureKind(step.output) : null;
    if (!name || (kind !== "sign-in" && kind !== "refused") || forbidsRatherThanSignsOut(step.output)) return;
    const parsed = parseStoredMcpServer(name, servers[name]);
    if (!parsed.ok || !isRemoteMcpServer(parsed.server)) return;
    if (deps.mcpOAuth.authState(name, parsed.server.url) === "signed-in") await deps.mcpOAuth.tokenRefused(name, parsed.server.url);
  };
}
