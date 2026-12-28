// The environment a boxed process gets: an allow-list, never the server's whole environment. The drivers already strip
// the workspace credentials and every PSV_CLOUD_ setting before a spawn (server/config.ts stripWorkspaceCredentialEnv);
// this is the second gate, applied at the box boundary, so a name a driver forgot never reaches a bot's shell.

/** Names a bot's engine, its tools and the proxies Perseva starts inside the box may read. */
export const BOX_ENV_NAMES: ReadonlySet<string> = new Set([
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "HOSTNAME", "PWD",
  "LANG", "LANGUAGE", "TZ", "TERM", "COLORTERM", "TMPDIR", "NO_COLOR", "FORCE_COLOR", "CI", "DEBUG",
  "NODE_ENV", "NODE_OPTIONS", "NODE_EXTRA_CA_CERTS", "NODE_USE_ENV_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "CURL_CA_BUNDLE",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "no_proxy", "all_proxy",
  "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "DISPLAY", "WAYLAND_DISPLAY",
  "AGENT_BROWSER_EXECUTABLE_PATH", "BROWSER", "BASH_MAX_TIMEOUT_MS", "ELECTRON_RUN_AS_NODE", "PYTHONUNBUFFERED", "PYTHONDONTWRITEBYTECODE",
  "GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL",
]);

/** Perseva's own variables a boxed process reads: what the harness sets for a bot's engine, its hooks and the MCP
 * proxies it starts. Security: no other `PSV_` name passes, whatever the operator set on the server (an SMTP URL, a
 * token); env.test.ts lists every `PSV_` name the server knows, so a new one needs a decision. */
export const BOX_ENV_PSV_NAMES: ReadonlySet<string> = new Set([
  "PSV_HARNESS_URL", "PSV_BOT_ID", "PSV_THREAD_ID", "PSV_COMMS_TOKEN", "PSV_TURN_DEPTH", "PSV_EXTERNAL_RUNTIME",
  "PSV_CHIEF_OF_STAFF", "PSV_PERSEVA", "PSV_SKILL_AUTHORING_ENABLED", "PSV_MEMORY_ENABLED", "PSV_SHARED_COMPUTERS_ENABLED",
  "PSV_VOICE_NOTES", "PSV_X_RESEARCH", "PSV_RESEARCH", "PSV_COMPUTER_SELECTION", "PSV_ROOM", "PSV_LEAVES_COMMANDS",
  "PSV_IMAGE_GENERATION", "PSV_MEETINGS", "PSV_AGENTS_TOOL_BRIDGE", "PSV_TOOL_LIMIT", "PSV_TOOL_SCHEMA_PROFILE",
  "PSV_MCP_CONFIG", "PSV_MCP_RESTART", "PSV_MCP_RESULT_BUDGET",
  "PSV_HOOK_URL", "PSV_HOOK_TOKEN_FILE", "PSV_HOOK_TIMEOUT_MS", "PSV_PERMISSION_TOOL_SCOPE",
  "PSV_CONNECTOR_UPSTREAM_URL", "PSV_CONNECTOR_UPSTREAM_HEADERS", "PSV_CONNECTOR_TOKEN", "PSV_CONNECTOR_ALLOWED_TOOLS",
  "PSV_CONNECTOR_SERVICE_SLUGS", "PSV_CONNECTOR_APP_TOOLS", "PSV_CONNECTOR_APP_TOOL_NAMES",
  "PSV_GATE_NAME", "PSV_GATE_UPSTREAM", "PSV_GATE_BUDGET", "PSV_GATE_SPILL_DIR", "PSV_GATE_SPILL_HINT", "PSV_GATE_TOOL_SCOPE",
  "PSV_GATE_DIRECTORY", "PSV_GATE_APPS", "PSV_REMOTE_MCP_SERVER", "PSV_REMOTE_MCP_DIRECTORY", "PSV_REMOTE_MCP_APPS",
  "PSV_CONTROL_URL", "PSV_CONTROL_TOKEN", "PSV_DRIVER_SAVED", "PSV_DRIVER_ASLEEP", "PSV_DESKTOP_DOOR", "PSV_COMPUTER_JOURNAL", "PSV_CUA_ARGS", "PSV_CUA_COMMAND", "PSV_CUA_PLATFORM",
  "PSV_PHONE_TOKEN", "PSV_ADB_PATH", "PSV_RESOURCES_PATH", "PSV_CODEX_AUTH_SOCKET", "PSV_CODEX_AUTH_SECRET",
  "PSV_COPILOT_MCP_CONFIG", "PSV_BROWSER_PROFILE", "PSV_BOX_PROBE", "PSV_EXTRA_PATH", "PSV_TEST_SEALED_PATH",
]);
/** Families of the same, one variable per server or kind: a harness MCP server's token, a gated or remote server's config. */
export const BOX_ENV_PSV_PREFIXES: readonly string[] = ["PSV_MCP_TOKEN_", "PSV_GATE_CONFIG_", "PSV_REMOTE_MCP_CONFIG_"];

/** Prefixes of the engines' own settings and keys (T0b replaces the keys with per-turn broker tokens). */
export const BOX_ENV_PREFIXES: readonly string[] = [
  "LC_", "PERSEVA_", "NPM_CONFIG_", "npm_config_",
  "ANTHROPIC_", "CLAUDE_", "CODEX_", "OPENAI_", "OPENCODE_", "OPENROUTER_", "GEMINI_", "GOOGLE_", "GROK_", "XAI_",
  "MISTRAL_", "CEREBRAS_", "GROQ_", "GREENFERENCE_", "MODELGO_", "META_", "MINIMAX_", "KIMI_", "MOONSHOT_", "CURSOR_", "FACTORY_", "CLINE_", "HERMES_",
  "MUSE_", "PI_", "DWEB_", "UNSLOTH_", "FAKE_CLAUDE_", "MCP_", "ANTIGRAVITY_", "AGY_",
];

/** Never, whatever the allow-list says: the control plane's settings and secrets, and the server's own placement. The
 * CLI's session token and server address (server/headless/client.ts) too: nothing in a box reads them, and one an
 * operator set on the server would otherwise pass under the engines' PERSEVA_ prefix. */
export const BOX_ENV_NEVER: ReadonlySet<string> = new Set([
  "PSV_LICENSE_KEY", "PSV_INSTALLATION_CREDENTIAL", "PSV_LOOPBACK_TRUST", "PSV_CLOUD_SECRETS_FD",
  "PSV_DATA_DIR", "PSV_STATIC_DIR", "PSV_DUCKDB_DIR", "PSV_PORT", "PSV_WEBHOOK_PORT",
  "PERSEVA_TOKEN", "PERSEVA_URL",
]);
export const BOX_ENV_NEVER_PREFIXES: readonly string[] = ["PSV_CLOUD_"];

/** `allow` is what one spawn vouches for: the keys the person saved for its engine, under whatever name that engine reads
 * (NANO_GPT_API_KEY, OPENCODE_API_KEY). Security: it lifts the allow-list and `deny` for that process only, and never for
 * a name of Perseva's own (`PSV_`) or one on the never-list. */
export function boxEnvironmentAllows(name: string, deny: ReadonlySet<string> = new Set(), allow: ReadonlySet<string> = new Set()): boolean {
  if (BOX_ENV_NEVER.has(name) || BOX_ENV_NEVER_PREFIXES.some((prefix) => name.startsWith(prefix))) return false;
  if (allow.has(name) && !name.startsWith("PSV_")) return true;
  if (deny.has(name)) return false;
  if (name.startsWith("PSV_")) return BOX_ENV_PSV_NAMES.has(name) || BOX_ENV_PSV_PREFIXES.some((prefix) => name.startsWith(prefix));
  return BOX_ENV_NAMES.has(name) || BOX_ENV_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** The box's environment: the allowed names of `env` with a value, in a fresh object. `deny` adds names (the workspace
 * credentials) that are refused even when a prefix would allow them. */
export function boxEnvironment(
  env: Record<string, string | undefined>,
  deny: ReadonlySet<string> = new Set(),
  allow: ReadonlySet<string> = new Set(),
): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || !boxEnvironmentAllows(name, deny, allow)) continue;
    kept[name] = value;
  }
  return kept;
}

/** The names of `env` that hold the value `instance` gave them: what the environment configured for one engine instance
 * (its saved keys) put in a spawn, for that spawn's `allowEnv`. */
export function instanceEnvNames(instance: Readonly<Record<string, string>>, env: Record<string, string | undefined>): string[] {
  return Object.keys(instance).filter((name) => env[name] !== undefined && env[name] === instance[name]);
}
