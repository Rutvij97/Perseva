// The few rows the server reads whole at every start, or from a timer: pages a bot showed, goals still working, and
// first-reply rescues left open. Each has an index of its own, so those reads touch these rows and not every message.
// Only a statement that repeats an index's WHERE may use it.
import type { Message } from "./store.ts";
import { prepared } from "./message-db.ts";

const RARE_KINDS = "kind IN ('app', 'goal.run')";
const RESCUE_ROW = "kind = 'activity' AND instr(json, '\"rescue\":') > 0";

export const RARE_ROW_INDEXES = `CREATE INDEX IF NOT EXISTS messages_rare ON messages(kind) WHERE ${RARE_KINDS};
    CREATE INDEX IF NOT EXISTS messages_rescue ON messages(at) WHERE ${RESCUE_ROW};`;

export function workingGoalRunMessages(): Array<{ threadId: string; message: Message }> {
  const rows = prepared(
      "SELECT thread_id, json FROM messages " +
      `WHERE ${RARE_KINDS} AND kind = 'goal.run' AND json_extract(json, '$.goalRun.status') = 'working'`,
    )
    .all() as Array<{ thread_id: string; json: string }>;
  return rows.map((row) => ({ threadId: row.thread_id, message: JSON.parse(row.json) as Message }));
}

/** First-reply rescue rows that never settled or ended: at boot, every one of them belongs to a turn that is gone. */
export function openRescueMessages(): Array<{ threadId: string; message: Message }> {
  const rows = prepared(
      `SELECT thread_id, json FROM messages WHERE ${RESCUE_ROW} AND json_extract(json, '$.tool.rescue') IS NOT NULL ` +
      "AND json_extract(json, '$.tool.rescue.settled') IS NULL AND json_extract(json, '$.tool.rescue.over') IS NULL",
    )
    .all() as Array<{ thread_id: string; json: string }>;
  return rows.map((row) => ({ threadId: row.thread_id, message: JSON.parse(row.json) as Message }));
}

export function appDocRefs(): string[] {
  const rows = prepared(`SELECT json_extract(json, '$.app.doc') AS doc FROM messages WHERE ${RARE_KINDS} AND kind = 'app' UNION SELECT h.value FROM messages m, json_each(m.json, '$.app.history') h WHERE m.${RARE_KINDS} AND m.kind = 'app'`).all() as Array<{ doc: unknown }>;
  return rows.flatMap((row) => (typeof row.doc === "string" && row.doc ? [row.doc] : []));
}

/** Pages shown with show_html `live`, newest first: the rows a server picks up again after a restart. */
export function liveAppRows(limit = 100): Array<{ threadId: string; messageId: string }> {
  return prepared(`SELECT thread_id AS threadId, id AS messageId FROM messages WHERE ${RARE_KINDS} AND kind = 'app' AND json_extract(json, '$.app.live') = 1 ORDER BY rowid DESC LIMIT ?`).all(limit) as Array<{ threadId: string; messageId: string }>;
}
