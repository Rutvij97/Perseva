import { join } from "node:path";

import { readRegularFile } from "../regular-file.ts";

/** The most of a project's `.mcp.json` that is read; a real one is a few kilobytes. */
const PROJECT_MCP_MAX_BYTES = 1024 * 1024;

/** `<cwd>/.mcp.json`, forwarded verbatim because --strict-mcp-config stops the CLI reading it.
 * A malformed file is ignored, and so is anything in its place that is not an ordinary file of a sane size: the folder is
 * the bot's to write, and this is read as every turn starts. */
export function projectMcpServers(cwd: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readRegularFile(join(cwd, ".mcp.json"), PROJECT_MCP_MAX_BYTES));
  } catch {
    return {};
  }
  const servers = (parsed as { mcpServers?: unknown } | null)?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) return {};
  const out: Record<string, unknown> = {};
  for (const [name, server] of Object.entries(servers as Record<string, unknown>)) {
    if (server && typeof server === "object" && !Array.isArray(server)) out[name] = server;
  }
  return out;
}
