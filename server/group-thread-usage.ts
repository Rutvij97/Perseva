import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import type { GroupThreadUsage } from "../shared/wire.ts";

type Row = { at: string; threadId: string; botId: string; botName?: string; input: number; output: number; cachedInput?: number; costUsd?: number | null };
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const valid = (row: Partial<Row> | null): row is Row => Boolean(row && typeof row.threadId === "string" && typeof row.botId === "string" && typeof row.at === "string" && Number.isFinite(Date.parse(row.at)) && finite(row.input) && finite(row.output));

type Summary = { usage: GroupThreadUsage; lastAt: number };
function addRow(totals: Map<string, Summary>, row: Row) {
  const summary = totals.get(row.threadId) ?? { usage: { input: 0, output: 0, costUsd: null, turns: 0, cachedInput: 0 }, lastAt: -Infinity };
  const total = summary.usage;
  const input = Math.trunc(row.input), output = Math.trunc(row.output);
  const cached = finite(row.cachedInput) ? Math.min(input, Math.trunc(row.cachedInput)) : undefined;
  total.input += input; total.output += output; total.turns++;
  if (cached === undefined) delete total.cachedInput;
  else if (total.cachedInput !== undefined) total.cachedInput += cached;
  if (finite(row.costUsd)) total.costUsd = (total.costUsd ?? 0) + row.costUsd;
  const at = Date.parse(row.at);
  if (at >= summary.lastAt) {
    summary.lastAt = at;
    total.lastTurn = { input, output, ...(cached === undefined ? {} : { cachedInput: cached }), costUsd: finite(row.costUsd) ? row.costUsd : null };
    total.lastSpeaker = { botId: row.botId, name: typeof row.botName === "string" && row.botName ? row.botName : row.botId };
  }
  totals.set(row.threadId, summary);
}

/** `read` and `ino`: how far the file was read and which file that was, while every line so far ended whole. */
type FileTotals = { stamp: string; totals: Map<string, Summary>; read?: number; ino?: number };

/** The rows written since the last read, when the file only grew: a month's file is appended to after every turn, and
 * reading all of it each time costs more the longer the month runs. Null when it must be read whole. */
function appended(path: string, before: FileTotals | undefined, size: number, ino: number): string | null {
  if (before?.read === undefined || before.ino !== ino || size <= before.read) return null;
  const bytes = Buffer.allocUnsafe(size - before.read);
  const fd = openSync(path, "r");
  try { if (readSync(fd, bytes, 0, bytes.length, before.read) !== bytes.length) return null; } finally { closeSync(fd); }
  return bytes[bytes.length - 1] === 0x0a ? bytes.toString("utf8") : null;
}

export class GroupUsageReader {
  private files = new Map<string, FileTotals>();
  private signature = "";
  private totals = new Map<string, GroupThreadUsage>();
  private dataDir: string;
  constructor(dataDir: string) { this.dataDir = dataDir; }

  refresh(): void {
    const dir = join(this.dataDir, "usage");
    let names: string[];
    try { names = readdirSync(dir).filter(name => /^\d{4}-\d{2}\.jsonl$/.test(name)).sort(); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      names = [];
    }
    const files = names.map(name => {
      const stat = statSync(join(dir, name));
      return { name, stamp: `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}`, size: stat.size, ino: stat.ino };
    });
    const signature = JSON.stringify(files.map(({ name, stamp }) => ({ name, stamp })));
    if (signature !== this.signature) {
      const next = new Map<string, FileTotals>();
      for (const { name, stamp, size, ino } of files) {
        let entry = this.files.get(name);
        if (entry?.stamp !== stamp) {
          const more = appended(join(dir, name), entry, size, ino);
          const text = more ?? readFileSync(join(dir, name), "utf8");
          const totals = more !== null && entry ? entry.totals : new Map<string, Summary>();
          for (const line of text.split("\n")) {
            try { const row = JSON.parse(line); if (valid(row)) addRow(totals, row); } catch {}
          }
          // Read on from here next time only if what was read is exactly the file as measured, ending on a whole line.
          const whole = more !== null || (Buffer.byteLength(text) === size && (size === 0 || text.endsWith("\n")));
          entry = { stamp, totals, ...(whole ? { read: size, ino } : {}) };
        }
        next.set(name, entry);
      }
      const summaries = new Map<string, Summary>();
      for (const entry of next.values()) {
        for (const [threadId, part] of entry.totals) {
          const total = summaries.get(threadId);
          if (!total) summaries.set(threadId, structuredClone(part));
          else {
            total.usage.input += part.usage.input;
            total.usage.output += part.usage.output;
            total.usage.turns += part.usage.turns;
            if (total.usage.cachedInput === undefined || part.usage.cachedInput === undefined) delete total.usage.cachedInput;
            else total.usage.cachedInput += part.usage.cachedInput;
            if (part.usage.costUsd !== null) total.usage.costUsd = (total.usage.costUsd ?? 0) + part.usage.costUsd;
            if (part.lastAt >= total.lastAt) {
              total.lastAt = part.lastAt;
              total.usage.lastTurn = part.usage.lastTurn;
              total.usage.lastSpeaker = part.usage.lastSpeaker;
            }
          }
        }
      }
      const totals = new Map([...summaries].map(([id, value]) => [id, value.usage]));
      this.files = next;
      this.totals = totals;
      this.signature = signature;
    }
  }

  forThread(threadId: string): GroupThreadUsage | undefined {
    const usage = this.totals.get(threadId);
    return usage ? structuredClone(usage) : undefined;
  }
}
