import { copyFileSync, statSync } from "node:fs";

const kept = new Set<string>();

/**
 * Call where a state file was read and gave nothing usable (cut short, hand-edited wrongly, written by a newer
 * version). If the file is there, its bytes are copied beside it as `<file>.unreadable` before the store's next save
 * replaces them, so starting empty never destroys what was there. Never throws; once per file in a run.
 * True when the file is there: the store's emptiness then means "not known", never "nothing was stored".
 */
export function keepDamagedState(file: string): boolean {
  try { if (!statSync(file).isFile()) return false; } catch (error) { return (error as NodeJS.ErrnoException)?.code !== "ENOENT"; }
  if (kept.has(file)) return true;
  kept.add(file);
  try { copyFileSync(file, `${file}.unreadable`); console.error(`${file} could not be used; its bytes are kept at ${file}.unreadable`); }
  catch (error) { console.error(`${file} could not be used, and could not be copied aside`, error); }
  return true;
}
