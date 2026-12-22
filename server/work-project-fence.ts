// Security invariant: a turn in a project's conversation acts on that project's instructions and files, which other
// bots and outside content have written into. Of Perseva's own routes it may reach only those listed here, so that
// nothing it does carries the project's content out (to the bot's own memory, to a teammate, a room, a skill, an
// automation or the person's profile) or changes what another conversation is told. A route that is not listed is
// refused: a new tool is closed to project turns until it is shown to keep the project in.
//
// Allowed: what works on the conversation's own machine and files, what answers the person in this conversation, the
// connected apps and sign-ins the bot already has, waiting and asking the person for a credential, and reading back
// earlier conversations (limited to the same project) and the bot's own notes (which no project can write). The host's own tools go through one route and are named in
// PROJECT_REFUSED_HOST_TOOLS.
const ALLOWED: ReadonlySet<string> = new Set([
  "/api/internal/tool-result", "/api/internal/hook", "/api/internal/agents",
  "/api/internal/computer/mcp", "/api/internal/browser/mcp", "/api/internal/computer-control", "/api/internal/computer/select",
  "/api/internal/vm-exec", "/api/internal/shared-computers",
  "/api/internal/options-card", "/api/internal/attach-file", "/api/internal/voice-note",
  "/api/internal/connectors/mcp", "/api/internal/connectors/request", "/api/internal/fill-login",
  "/api/internal/session-search", "/api/internal/session-read",
  "/api/internal/request-credential", "/api/internal/request-sign-in", "/api/internal/waits", "/api/internal/waits/cancel", "/api/internal/tool-timing",
  "/api/internal/core/tool",
]);

/** Kept things and the bot's soul are the bot's everywhere: a project's turn changes neither. */
export const PROJECT_REFUSED_HOST_TOOLS: ReadonlySet<string> = new Set(["remember_thing", "soul_update"]);

export const PROJECT_TURN_REFUSAL = "That is not available in a project's conversation. What happens in a project stays in it, so from here nothing is written to your own or your team's memory, handed to another bot, posted to a room, or set up to run later, and your profile and skills are not changed. Do the work in this conversation, keep what the project needs in a file in its shared folder, and tell the person what you could not do.";

export function projectRouteRefused(_method: string, path: string): boolean {
  return !ALLOWED.has(path);
}
