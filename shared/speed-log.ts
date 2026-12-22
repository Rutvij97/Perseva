// What the speed log may keep of a request's address: the words of the app's own routes, and nothing a person chose.
// A connector, a skill or a file can be named after a client, so a part of a path that is not one of these words is
// kept only as ":name" (an id as ":id"). The page reduces a path before sending it and the server does so again
// before writing it, so neither depends on the other.

/** The fixed words of the app's own request paths. A word missing here is logged as ":name": nothing is lost but detail. */
const ROUTE_WORDS = new Set([
  "api", "bots", "threads", "tasks", "messages", "message", "file", "files", "parts", "groups", "read", "setup", "holds", "routines", "run", "runs", "webhooks",
  "work-projects", "conversations", "huddle", "inbox", "done", "config", "search", "team-map", "team", "people", "sidebar-sections", "calendar-calls", "plan-usage",
  "usage", "mcp", "servers", "test", "skills", "memory", "computer", "control", "viewer-close", "browser", "instances", "models", "auth", "pairing", "session",
  "attachments", "upload", "download", "avatar", "notifications", "events", "state", "snapshot", "projects", "apps", "connections", "connectors", "triggers", "library",
  "pages", "goal", "goals", "queue", "interrupt", "approve", "decide", "requests", "export", "import", "backups", "update", "updates", "version", "health",
]);

/** After one of these comes a name a person chose (a file, a skill, a connector), whatever it happens to spell. */
const NAMED_AFTER = new Set(["files", "file", "skills", "servers", "connectors", "connections", "apps", "attachments", "pages", "library", "people"]);

/** A request's path with what identifies a bot, a conversation, a file or anything a person named taken out. */
export function plainPath(url: string): string {
  let pathname: string;
  try { pathname = new URL(url, "http://x").pathname; } catch { return ""; }
  const parts = pathname.split("/").filter(Boolean).map((part, at, all) => {
    if (part === ":id" || part === ":name") return part;
    if (at > 0 && NAMED_AFTER.has(all[at - 1]!) && !/^\d+$/.test(part)) return /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(part) || /^[\w-]{20,}$/.test(part) ? ":id" : ":name";
    if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(part) || /^[\w-]{20,}$/.test(part) || /^\d+$/.test(part)) return ":id";
    return ROUTE_WORDS.has(part) ? part : ":name";
  });
  return `/${parts.join("/")}`.slice(0, 80);
}

/** The kinds of row the page sends. */
export const SPEED_ROW_KINDS: readonly string[] = ["load", "stall", "input", "request", "scroll", "page"];
