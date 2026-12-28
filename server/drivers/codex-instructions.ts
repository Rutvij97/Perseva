// Codex owns history; this receipt only remembers which bot rules and which
// volatile context digest the native thread last carried.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../config.ts";
import { writeFileAtomic } from "../atomic.ts";
import { volatileUpdate, volatileUpdateNote } from "./prompt-split.ts";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export interface CodexInstructionReceipt {
  instructions: string;
  volatile?: string;
  /** The volatile context's parts by their own digests. Absent in a receipt written before parts were tracked: its
   * thread is told of the next change whole, once. */
  sections?: Record<string, string>;
}

const isFingerprint = (value: string) => /^[0-9a-f]{64}$/.test(value);

function parseReceipt(raw: string | undefined): CodexInstructionReceipt | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (isFingerprint(trimmed)) return { instructions: trimmed };
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as { instructions?: unknown; volatile?: unknown; sections?: unknown };
      const sections = record.sections;
      if (typeof record.instructions === "string" && isFingerprint(record.instructions)) {
        return {
          instructions: record.instructions,
          ...(typeof record.volatile === "string" && isFingerprint(record.volatile) ? { volatile: record.volatile } : {}),
          ...(sections && typeof sections === "object" && !Array.isArray(sections) && Object.values(sections).every((value) => typeof value === "string")
            ? { sections: sections as Record<string, string> } : {}),
        };
      }
    }
  } catch {}
  return null;
}

/** Preserve native configured rules when overriding Codex's developer slot. */
export function codexDeveloperInstructions(config: unknown, botInstructions: string): string {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("Codex returned no effective configuration; cannot safely update bot instructions.");
  }
  const configured = (config as Record<string, unknown>).developer_instructions;
  if (configured != null && typeof configured !== "string") {
    throw new Error("Codex returned invalid developer instructions; cannot safely update bot instructions.");
  }
  // Native rules go last, keeping their precedence over the bot's.
  return configured
    ? `${botInstructions || "No Perseva bot-specific instructions remain."}\n\n${configured}`
    : botInstructions;
}

const receiptFile = (key: string, nativeThreadId: string) =>
  join(DATA_DIR, "codex-instructions", `${digest(JSON.stringify([key, nativeThreadId]))}.sha256`);

/** Codex compacted the thread: the context notes it was sent may be summarized away, so the next turn sends them all. */
export function forgetCodexVolatile(key: string, nativeThreadId: string): void {
  const path = receiptFile(key, nativeThreadId);
  try {
    const previous = parseReceipt(readFileSync(path, "utf8"));
    if (previous?.volatile !== undefined) writeFileAtomic(path, JSON.stringify({ instructions: previous.instructions }), { mode: 0o600 });
  } catch { /* no receipt: nothing was sent that could be lost */ }
}

export async function syncCodexInstructions(
  key: string,
  nativeThreadId: string,
  instructions: string,
  volatile: string,
  resumed: boolean,
  request: (method: string, params: Record<string, unknown>) => Promise<unknown>,
  mentionTurn = false,
): Promise<{ volatileNote: string; commitVolatile: (() => void) | null }> {
  const directory = join(DATA_DIR, "codex-instructions");
  const path = receiptFile(key, nativeThreadId);
  const fingerprint = digest(instructions);
  const volatileFingerprint = digest(volatile);
  let previous: CodexInstructionReceipt | null;
  try {
    previous = parseReceipt(readFileSync(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    previous = null;
  }
  if (resumed && previous?.instructions !== fingerprint) {
    // Codex 0.153.4 keeps the old initial developer message until compaction, so an update is appended
    // only on change. inject_items flushes history before acknowledging; only then is the receipt written.
    try {
      await request("thread/inject_items", {
        threadId: nativeThreadId,
        items: [{
          type: "message",
          role: "developer",
          content: [{
            type: "input_text",
            text: "The following replaces the previous developer instruction block supplied by Perseva, including its native configured rules and bot-specific instructions. Other Codex instructions and permissions still apply.\n\n"
              + (instructions || "No Perseva bot-specific instructions remain."),
          }],
        }],
      });
    } catch (error) {
      if (error instanceof Error && /method not found|unknown method/i.test(error.message)) {
        throw new Error(`This Codex version cannot update bot instructions in a resumed session. Update Codex and retry: ${error.message}`, { cause: error });
      }
      throw error;
    }
  }
  const unchanged = resumed && previous?.volatile === volatileFingerprint && !mentionTurn;
  const update = volatileUpdate(volatile, resumed ? previous?.sections ?? null : null, mentionTurn);
  const volatileNote = unchanged ? "" : volatileUpdateNote(update.say, typeof previous?.volatile === "string" && previous.volatile !== digest(""));
  if (!resumed || previous?.instructions !== fingerprint) {
    // The volatile digest stays pending until the provider accepts the turn, so a rejected one redelivers.
    mkdirSync(directory, { recursive: true });
    writeFileAtomic(path, JSON.stringify({ instructions: fingerprint }), { mode: 0o600 });
  }
  const commitVolatile = previous?.instructions === fingerprint && previous?.volatile === volatileFingerprint
    ? null
    : () => {
        mkdirSync(directory, { recursive: true });
        writeFileAtomic(path, JSON.stringify({ instructions: fingerprint, volatile: volatileFingerprint, sections: update.sections }), { mode: 0o600 });
      };
  return { volatileNote, commitVolatile };
}
