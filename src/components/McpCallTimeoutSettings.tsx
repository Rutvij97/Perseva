import {
  MAX_MCP_CALL_TIMEOUT_MINUTES,
  MIN_MCP_CALL_TIMEOUT_MINUTES,
  mcpCallTimeoutMinutes,
  parseMcpCallTimeoutMinutes,
} from "@/lib/mcp-call-timeout";
import { t } from "@/lib/i18n";
import { MinutesSetting } from "./MinutesSetting";

export function McpCallTimeoutSettings() {
  return (
    <MinutesSetting
      id="mcp-call-timeout"
      min={MIN_MCP_CALL_TIMEOUT_MINUTES}
      max={MAX_MCP_CALL_TIMEOUT_MINUTES}
      parse={parseMcpCallTimeoutMinutes}
      change={(minutes) => ({ mcp: { callTimeoutMinutes: minutes } })}
      read={mcpCallTimeoutMinutes}
      words={{
        label: t("settings.mcpCalls.label"),
        minutes: t("settings.mcpCalls.minutes"),
        help: t("settings.mcpCalls.help"),
        range: t("settings.mcpCalls.range"),
        error: t("settings.mcpCalls.error"),
      }}
    />
  );
}
