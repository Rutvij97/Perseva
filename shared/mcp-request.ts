/** Security: display data only. An update's change (the bot's fields, its secretRefs) stays in the server's memory until
 * the person answers and never reaches the wire or messages.json, so after a restart a Change card can only expire. A
 * Turn on or Remove card holds no fields, so it still applies after a restart. */
export interface McpChangeRequest {
  requestId: string;
  botId: string;
  threadId: string;
  action: "enable" | "update" | "remove";
  name: string;
  /** A keyed hash (hex) of what the saved server runs or reaches, with which keys, where and for whom: an answer applies
   * only while the server is still the one the card asked about, headers, env and masked arguments included. Security: the card is stored, synced to
   * phones and visible to teammates, so the hash is made with a key only the server holds (server/mcp-card-key.ts); a
   * reader cannot guess a secret in the server from it. */
  targetHash: string;
  result?: { state: "applied" | "denied" | "expired" | "failed"; text: string };
  /** The bot's parked turn took the result. */
  resumed?: boolean;
}
