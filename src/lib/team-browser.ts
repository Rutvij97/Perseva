/** A bot's browser belongs to the conversation: a project's conversation has that project's browser, and on a Team Cloud
 * a member's own or a group chat's. So every view names the conversation shown, and the server decides which browser that is. */
export function browserScope(threadId: string | undefined): Record<string, string> {
  return threadId ? { threadId } : {};
}

export function withBrowserScope(path: string, scope: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(scope).toString();
  return query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path;
}
