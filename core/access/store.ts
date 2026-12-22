// Copyright (c) 2026 the Perseva authors.
import type { ClockPort, FsPort } from "../ports.ts";
import { readState } from "../state-file.ts";
import { emptyAccess, type AccessState } from "./access.ts";

const VERSION = 1;

export interface AccessStore {
  state(): AccessState;
  /** Writes the whole state. A write that fails changes nothing in memory. */
  save(next: AccessState): void;
  /** One line in the append-only record the owner can read: who did what, never a token. */
  audit(event: { what: string; person?: string; share?: string; detail?: string }): void;
  /** The newest lines of that record, newest first. A line that cannot be read is left out. */
  audited(limit: number): AuditLine[];
}

export interface AuditLine {
  at: number;
  what: string;
  person?: string;
  share?: string;
  detail?: string;
}

export function openAccessStore(deps: { fs: FsPort; clock: ClockPort; path: string; auditPath: string }): AccessStore {
  const { fs, clock, path, auditPath } = deps;
  // A file that cannot be used starts everyone from nothing, which closes every door; the file itself is kept beside it.
  let current = readState(fs, path, (data): AccessState | undefined => {
    const file = data as { version?: number; access?: Partial<AccessState> } | null;
    if (file?.version !== VERSION || !file.access) return undefined;
    const list = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);
    return { people: list(file.access.people), invitations: list(file.access.invitations), shares: list(file.access.shares), sessions: list(file.access.sessions), comments: list(file.access.comments) };
  }) ?? emptyAccess();
  return {
    state: () => current,
    save(next) {
      fs.writeAtomic(path, JSON.stringify({ version: VERSION, access: next }));
      current = next;
    },
    audited(limit) {
      let text: string | null | undefined;
      try { text = fs.readText(auditPath); } catch { text = null; }
      const out: AuditLine[] = [];
      for (const line of (text ?? "").split("\n").filter(Boolean).slice(-Math.max(1, limit)).reverse()) {
        try {
          const one = JSON.parse(line) as Partial<AuditLine>;
          if (typeof one.at === "number" && typeof one.what === "string") out.push(one as AuditLine);
        } catch {
          // A cut-off last line after a crash is not worth failing the whole read.
        }
      }
      return out;
    },
    audit(event) {
      try {
        fs.appendText(auditPath, JSON.stringify({ at: clock.now(), ...event }) + "\n");
      } catch {
        // The record is for the owner to read; failing to write a line of it must not fail what the line is about.
      }
    },
  };
}
