import { TOOL_BRIDGE_ENV } from "./agents-bridge.ts";
import { TOOL_LIMIT_ENV } from "../tool-count-limit.ts";

/** The settings the harness gives the agents MCP server, and the only ones a request may carry over HTTP. */
export const AGENTS_MCP_ENV = ["PSV_BOT_ID", "PSV_THREAD_ID", "PSV_TURN_DEPTH", "PSV_EXTERNAL_RUNTIME", "PSV_CHIEF_OF_STAFF",
  "PSV_SKILL_AUTHORING_ENABLED", "PSV_MEMORY_ENABLED", "PSV_SHARED_COMPUTERS_ENABLED", "PSV_VOICE_NOTES",
  "PSV_X_RESEARCH", "PSV_RESEARCH", "PSV_PERSEVA", "PSV_COMPUTER_SELECTION", "PSV_ROOM", "PSV_IMAGE_GENERATION", "PSV_MEETINGS", "PSV_LEAVES_COMMANDS", TOOL_BRIDGE_ENV, TOOL_LIMIT_ENV] as const;
