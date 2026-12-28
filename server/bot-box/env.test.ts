import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { BOX_ENV_NAMES, BOX_ENV_NEVER, BOX_ENV_PSV_NAMES, BOX_ENV_PSV_PREFIXES, boxEnvironment, boxEnvironmentAllows, instanceEnvNames } from "./env.ts";

/** Every other `PSV_` name the server's code knows: decided to stay on the server, never in a bot's environment. A name
 * ending in `_` is a family (`PSV_CLOUD_*`). */
const SERVER_ONLY_PSV: ReadonlySet<string> = new Set([
  "PSV_ACP_LIMIT_QUIET_MS", "PSV_ACP_NO_SIGNS_STOP_MS", "PSV_ACP_PLAN_LINES", "PSV_ACP_QUIET_NOTICE_MS",
  "PSV_ACP_QUIET_TICK_MS", "PSV_ACP_SESSION_IDLE_", "PSV_ACP_SHARED_RECYCLE_MS", "PSV_ADMIN_", "PSV_ADMIN_MEMBERSHIP",
  "PSV_ADMIN_URL", "PSV_ADMIN_WORKSPACE", "PSV_AGENT_BROWSER_PATH", "PSV_AI_CHECKS", "PSV_ANTHROPIC_API_KEY",
  "PSV_ANTHROPIC_API_URL", "PSV_APP_VERSION", "PSV_ATTACHMENTS_MAX_BYTES", "PSV_AZURE_OPENAI_LIVE_DEPLOYMENT",
  "PSV_AZURE_OPENAI_LIVE_ENDPOINT", "PSV_BOAT_API", "PSV_BOT_BOX", "PSV_BOX_CANARY", "PSV_BRAND_FILE",
  "PSV_BROWSER_CONNECTION", "PSV_BROWSER_IDLE_HANDOVER_MS", "PSV_BROWSER_LANG", "PSV_BROWSER_LEGACY_SHELL",
  "PSV_BROWSER_MAX_RUNNING", "PSV_BROWSER_SANDBOX", "PSV_BROWSER_SCREEN", "PSV_BROWSER_TIMEZONE", "PSV_BROWSER_TIMING",
  "PSV_BUG_REPORT_URL", "PSV_CADDY_PATH", "PSV_CHROME_PATH", "PSV_CLAUDE_AUTOCOMPACT",
  "PSV_CLAUDE_INHERIT_USER_CONFIG", "PSV_CLAUDE_SESSION_IDLE_", "PSV_CLI_OWNER_STDIN", "PSV_CLI_PREFIX",
  "PSV_CLOUDFLARED_PATH", "PSV_CLOUD_", "PSV_CLOUD_ADMIN_URL", "PSV_CLOUD_AI_TOKEN", "PSV_CLOUD_AI_URL",
  "PSV_CLOUD_BOAT_TOKEN", "PSV_CLOUD_BOAT_URL", "PSV_CLOUD_BOOTSTRAP_SECRET", "PSV_CLOUD_CAPS_DROPPED",
  "PSV_CLOUD_CLIENT_IP_HEADER", "PSV_CLOUD_COMPUTER_IDLE_MS", "PSV_CLOUD_COMPUTER_START_BUDGET_MS",
  "PSV_CLOUD_CONNECTED_APPS_GRANT", "PSV_CLOUD_DECIDER_TOKEN", "PSV_CLOUD_DECIDER_URL", "PSV_CLOUD_EDGE_ACME_EMAIL",
  "PSV_CLOUD_EDGE_ACME_FALLBACK_ONLY", "PSV_CLOUD_EDGE_BIN", "PSV_CLOUD_EDGE_CERT_ISSUERS",
  "PSV_CLOUD_EDGE_CLIENT_IP_HEADER", "PSV_CLOUD_EDGE_CONFIG", "PSV_CLOUD_EDGE_HOLD", "PSV_CLOUD_EDGE_STORAGE",
  "PSV_CLOUD_EDGE_TLS", "PSV_CLOUD_EDGE_TRUSTED_PROXIES", "PSV_CLOUD_EXPORT_ONLY", "PSV_CLOUD_HARDEN",
  "PSV_CLOUD_IMAGE", "PSV_CLOUD_LEGACY_ORIGINS", "PSV_CLOUD_MACHINE_ID", "PSV_CLOUD_MOVES",
  "PSV_CLOUD_PUBLIC_HOST", "PSV_CLOUD_ROLE", "PSV_CLOUD_SECRETS_FD", "PSV_CLOUD_STAGING",
  "PSV_CLOUD_TEAM_ID", "PSV_CLOUD_TEAM_LANGUAGE", "PSV_CLOUD_TEAM_NAME",
  "PSV_CLOUD_TRUSTED_PROXIES", "PSV_CLOUD_TUNNEL_BIN", "PSV_CLOUD_TUNNEL_TOKEN", "PSV_CLOUD_VOICE_TOKEN",
  "PSV_CLOUD_VOICE_URL", "PSV_CLOUD_X_TOKEN", "PSV_CLOUD_X_URL", "PSV_CODEX_LAUNCH_SLOTS",
  "PSV_COMPOSIO_API", "PSV_COMPOSIO_BROKER", "PSV_COMPOSIO_BROKER_TOKEN",
  "PSV_COMPOSIO_BROKER_URL", "PSV_COMPOSIO_TOOLKITS_API", "PSV_COMPUTER_CALL_ACT_WITHIN_MS",
  "PSV_COMPUTER_CALL_WAIT_MS", "PSV_COMPUTER_WAIT_MAX_MS", "PSV_CONTROL_PORT",
  "PSV_CREDENTIAL_STORE", "PSV_CUSTOM_IMAGE_KEY", "PSV_DATA_DIR", "PSV_DECISION_RETENTION_DAYS",
  "PSV_DEEPSEEK_API_KEY", "PSV_DESKTOP_LAUNCH_ID", "PSV_DESKTOP_PARENT", "PSV_DEVS_STATUS_MS",
  "PSV_DEV_TRUST_LOCAL_BROWSER", "PSV_DISABLE_MODEL_MANIFEST_FETCH", "PSV_DUCKDB_DIR", "PSV_DUCKDB_MAX_TEMP_SIZE",
  "PSV_DUCKDB_MEMORY_LIMIT", "PSV_ELEVENLABS_API", "PSV_ENGINE_MEMORY", "PSV_ENTERPRISE_DIR", "PSV_ENVIRONMENT_LABEL", "PSV_EOF", "PSV_ERROR_REPORTS", "PSV_ERROR_REPORT_URL",
  "PSV_FIRST_REPLY_NOTICE_MS", "PSV_FISH_AUDIO_API", "PSV_FISH_AUDIO_API_KEY", "PSV_FLEET_PACKAGE", "PSV_FLEET_SOCKET", "PSV_GATE_",
  "PSV_GEMINI_API_KEY", "PSV_GEMINI_IMAGE_KEY", "PSV_GEMINI_TTS_API", "PSV_GOAL_WAIT_MAX_MS",
  "PSV_GREENFERENCE_API_KEY", "PSV_GROQ_API_KEY", "PSV_HELPER_INSTANCE", "PSV_HELPER_MODEL", "PSV_HOOKS", "PSV_HOOK_",
  "PSV_HOSTED_", "PSV_HOSTED_MODELS", "PSV_HOSTED_MODEL_TOKEN", "PSV_HOSTED_MODEL_URL", "PSV_INSTALL", "PSV_INSTALLATION_CREDENTIAL",
  "PSV_JEV_API_KEY", "PSV_LAN", "PSV_LICENSE_KEY", "PSV_LINUX_GPU", "PSV_LIVE_PROVIDER", "PSV_LOCAL_VM_PRIVATE_NETWORK",
  "PSV_LOCAL_VM_UPDATE_WAIT_MS",
  "PSV_LOOPBACK_TRUST", "PSV_LOOP_GUARD", "PSV_LOOP_GUARD_STOP_AT", "PSV_META_API_KEY", "PSV_MODELGO_API_KEY", "PSV_OPENAI_API_KEY",
  "PSV_OPENAI_IMAGE_KEY", "PSV_OPENAI_LIVE_KEY", "PSV_OPENAI_LIVE_URL", "PSV_OPENROUTER_API_KEY",
  "PSV_OPENROUTER_DECIDER_KEY", "PSV_PORT", "PSV_POSTIZ_API_KEY",
  "PSV_POSTIZ_CLOUD_URL", "PSV_PROCESS_ID", "PSV_PUBLIC_IPV4", "PSV_PUBLIC_URL", "PSV_QUOTA_SWITCH",
  "PSV_RELEASE_API", "PSV_RELEASE_DOWNLOAD", "PSV_REPLAY_TOOL_HISTORY", "PSV_ROOM_SESSIONS", "PSV_SAFETY_FLOOR", "PSV_SERVER_COMPILE_CACHE", "PSV_SERVER_NAME",
  "PSV_SERVER_UPDATE_DIR",
  "PSV_SERVICE_RELAY_TOKEN", "PSV_SESSION_IDLE_MIN_MS", "PSV_SESSION_IDLE_MS", "PSV_SESSION_MAX_DAYS", "PSV_SESSION_TTL_DAYS",
  "PSV_SHARED_WORKSPACE_FULL_ACCESS", "PSV_SIGNIN_EMAILS", "PSV_SIGNIN_MEMBER_EMAILS", "PSV_SIGNIN_SMTP_FROM",
  "PSV_SIGNIN_SMTP_URL", "PSV_SKILLS_DIR", "PSV_SMOKE_BUNDLED_CUA", "PSV_SMOKE_CUA", "PSV_SMOKE_KEEP_OPEN",
  "PSV_SMOKE_TEST", "PSV_SSE_HEARTBEAT_MS", "PSV_STATIC_DIR", "PSV_SYNC_ROOT", "PSV_TAILNET_ADDRESSES", "PSV_TAILNET_NAME", "PSV_TAILNET_SERVED",
  "PSV_TEST_INTERNAL_CAPABILITY_KEY", "PSV_TEST_ORG_LIBRARY_KEY",
  "PSV_TEST_PLAN_USAGE_FILE", "PSV_TEST_TAILNET_STAND_IN", "PSV_TOOL_STALL_MS", "PSV_TREG_KEY", "PSV_TREG_URL", "PSV_TTS_DEFAULT_VOICE",
  "PSV_TTS_KEY", "PSV_TUNNEL_SOCKET", "PSV_TURN_STALL_MS", "PSV_UPDATE_CHANNEL", "PSV_UPDATE_INSTALL",
  "PSV_USER_DATA", "PSV_WARM_SUMMARY", "PSV_WARM_SUMMARY_TIME_SCALE", "PSV_WEBHOOK_PORT", "PSV_WEBHOOK_PUBLIC_URL", "PSV_WEBHOOK_SOCKET",
  "PSV_WORKERS_AI_TOKEN", "PSV_XAI_TTS_API",
]);

const ROOT = new URL("../../", import.meta.url);

/** The `PSV_` names in the code the server runs, and in what starts it (the desktop app). */
function knownPsvNames(): string[] {
  const files = execFileSync("git", ["ls-files", "server", "shared", "electron"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter((file) => /\.(?:ts|mts|mjs|cjs|js)$/.test(file) && !/\.test\.|\/testing\/|node-test/.test(file));
  const names = new Set<string>();
  for (const file of files) for (const match of readFileSync(new URL(file, ROOT), "utf8").matchAll(/\bPSV_[A-Z0-9_]+\b/g)) names.add(match[0]);
  return [...names].sort();
}

describe("the box's environment allow-list", () => {
  it("keeps what an engine needs and drops the server's own settings and the control plane", () => {
    const kept = boxEnvironment({
      PATH: "/usr/bin", HOME: "/data", LANG: "C.UTF-8", TZ: "Europe/Berlin", LC_ALL: "C", TERM: "xterm",
      ANTHROPIC_API_KEY: "sk-ant-1", ANTHROPIC_BASE_URL: "http://127.0.0.1:18080/b/t/anthropic", CLAUDE_CONFIG_DIR: "/data/.claude",
      OPENAI_API_KEY: "sk-1", CODEX_HOME: "/data/.codex", PSV_HOOK_URL: "http://127.0.0.1:8799/api/internal/hook", PSV_COMMS_TOKEN: "cap",
      HTTPS_PROXY: "http://127.0.0.1:3128", NO_PROXY: "127.0.0.1", NPM_CONFIG_LOGLEVEL: "error", ELECTRON_RUN_AS_NODE: "1",
      PSV_CLOUD_BOOTSTRAP_SECRET: "s", PSV_CLOUD_MACHINE_ID: "m", PSV_CLOUD_ADMIN_URL: "https://a", PSV_LICENSE_KEY: "k",
      PSV_DATA_DIR: "/data/.perseva", PSV_PORT: "8799", PSV_LOOPBACK_TRUST: "owner", AWS_SECRET_ACCESS_KEY: "aws", SSH_AUTH_SOCK: "/x",
      SOME_RANDOM_NAME: "x", EMPTY: undefined,
    });
    expect(Object.keys(kept).sort()).toEqual([
      "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "ELECTRON_RUN_AS_NODE", "HOME", "HTTPS_PROXY", "LANG", "LC_ALL",
      "NO_PROXY", "NPM_CONFIG_LOGLEVEL", "OPENAI_API_KEY", "PATH", "PSV_COMMS_TOKEN", "PSV_HOOK_URL", "TERM", "TZ",
    ]);
  });

  it("a denied name loses even against an allowing list or prefix, and the never-list beats everything", () => {
    expect(boxEnvironmentAllows("PSV_COMMS_TOKEN")).toBe(true);
    expect(boxEnvironmentAllows("PSV_COMMS_TOKEN", new Set(["PSV_COMMS_TOKEN"]))).toBe(false);
    expect(boxEnvironmentAllows("ANTHROPIC_API_KEY", new Set(["ANTHROPIC_API_KEY"]))).toBe(false);
    expect(boxEnvironmentAllows("PSV_COMPOSIO_BROKER_TOKEN")).toBe(false);
    for (const name of BOX_ENV_NEVER) expect(boxEnvironmentAllows(name), name).toBe(false);
    expect(boxEnvironmentAllows("PSV_CLOUD_ANYTHING")).toBe(false);
    expect(boxEnvironmentAllows("PSV_CLOUDFLARED_PATH")).toBe(false);
    expect(BOX_ENV_NAMES.has("PATH")).toBe(true);
  });

  // The CLI's session token and server address (server/headless/client.ts, scripts/mcp-server.ts): an operator may put
  // them in the server's environment, and nothing that runs in a box reads them. The engines' own PERSEVA_ keys
  // (PERSEVA_CODEX_API_KEY, PERSEVA_CHATGPT_TOKEN) still pass, and a spawn's allowEnv never lifts these two.
  it("keeps the CLI's session token and server address on the server, and the engines' PERSEVA_ keys in the box", () => {
    const kept = boxEnvironment(
      { PERSEVA_TOKEN: "psv_sess_x", PERSEVA_URL: "http://127.0.0.1:8799", PERSEVA_CODEX_API_KEY: "k", PERSEVA_CHATGPT_TOKEN: "t" },
      new Set(), new Set(["PERSEVA_TOKEN", "PERSEVA_URL"]),
    );
    expect(Object.keys(kept).sort()).toEqual(["PERSEVA_CHATGPT_TOKEN", "PERSEVA_CODEX_API_KEY"]);
  });

  it("keeps what Antigravity's runtime is started with: its harness, its file storage switch and the browser hook", () => {
    for (const name of ["ANTIGRAVITY_HARNESS_PATH", "AGY_ACP_FORCE_FILE_STORAGE", "BROWSER", "GEMINI_HOME"]) expect(boxEnvironmentAllows(name), name).toBe(true);
  });

  it("keeps the keys one spawn vouches for, under any name, past the allow-list and the deny, never past the never-list or PSV_", () => {
    const deny = new Set(["OPENCODE_API_KEY", "PSV_COMPOSIO_BROKER_TOKEN"]);
    const allow = new Set(["NANO_GPT_API_KEY", "OPENCODE_API_KEY", "PSV_LICENSE_KEY", "PSV_CLOUD_AI_TOKEN", "PSV_COMPOSIO_BROKER_TOKEN"]);
    const env = { NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "o", PSV_LICENSE_KEY: "l", PSV_CLOUD_AI_TOKEN: "c", PSV_COMPOSIO_BROKER_TOKEN: "b", DEEPSEEK_API_KEY: "d" };
    expect(boxEnvironment(env, deny, allow)).toEqual({ NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "o" });
    expect(boxEnvironment(env, deny)).toEqual({});
  });

  it("vouches only for the names the engine instance's own environment set, with its own value", () => {
    expect(instanceEnvNames({ NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "o", GONE: "g" }, { NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "server's", PATH: "/usr/bin" }))
      .toEqual(["NANO_GPT_API_KEY"]);
  });

  it("passes only the PSV_ names a boxed process reads; an operator's own settings stay on the server", () => {
    const kept = boxEnvironment({
      PSV_SIGNIN_SMTP_URL: "smtp://user:pass@mail.example.com", PSV_SIGNIN_EMAILS: "a@example.com", PSV_PHONE_SECRET_PUBLIC_KEY: "k",
      PSV_TEST_INTERNAL_CAPABILITY_KEY: "k", PSV_PUBLIC_URL: "https://x", PSV_SOMETHING_NEW: "x", PSV_EXTRA_PATH: "/opt/tools/bin",
      PSV_MCP_TOKEN_BROWSER: "t", PSV_GATE_CONFIG_ab12: "{}", PSV_REMOTE_MCP_CONFIG_cd34: "{}", PSV_HARNESS_URL: "http://127.0.0.1:8799",
    });
    expect(Object.keys(kept).sort()).toEqual(["PSV_EXTRA_PATH", "PSV_GATE_CONFIG_ab12", "PSV_HARNESS_URL", "PSV_MCP_TOKEN_BROWSER", "PSV_REMOTE_MCP_CONFIG_cd34"]);
  });

  it("every PSV_ name the server knows has a decision: passed to a bot's box or kept on the server", () => {
    const passed = (name: string) => BOX_ENV_PSV_NAMES.has(name) || BOX_ENV_PSV_PREFIXES.includes(name);
    const undecided = knownPsvNames().filter((name) => !passed(name) && !SERVER_ONLY_PSV.has(name));
    expect(undecided, "add each to BOX_ENV_PSV_NAMES in env.ts if a bot's engine, hook or MCP proxy reads it, else to SERVER_ONLY_PSV here").toEqual([]);
    expect([...BOX_ENV_PSV_NAMES].filter((name) => SERVER_ONLY_PSV.has(name))).toEqual([]);
    for (const name of SERVER_ONLY_PSV) if (!name.endsWith("_")) expect(boxEnvironmentAllows(name), name).toBe(false);
  });

  it("returns a fresh object, never the caller's", () => {
    const source = { PATH: "/usr/bin" };
    const kept = boxEnvironment(source);
    kept.PATH = "/changed";
    expect(source.PATH).toBe("/usr/bin");
  });
});
