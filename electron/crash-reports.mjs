// Copyright (c) 2026 the Perseva authors.
// What the desktop shell saw fail, kept until its server can be told. A failure of the shell's own process ends the
// server with it, so the failure waits in a file and is sent at the next start. The server scrubs every report and
// decides whether it goes any further; nothing is sent from here to anywhere but this computer's own server.
import fs from "node:fs";
import path from "node:path";

import { formatDesktopCrashRecord } from "./diagnostics.mjs";

export const FAILURE_QUEUE_MAX_BYTES = 64 * 1024;
const MESSAGE_CHARS = 2_000, STACK_LINES = 30;

/** A crash event as a report, or null for one that is not a failure (a clean exit, an unknown shape). */
export function desktopFailure(event = {}) {
  if (event.kind === "main") {
    const error = event.error;
    const message = typeof error?.message === "string" ? error.message : typeof error === "string" ? error : "";
    const stack = typeof error?.stack === "string" ? error.stack.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("at ")).slice(0, STACK_LINES) : [];
    if (!message && !stack.length) return null;
    return { place: "desktop", name: typeof error?.name === "string" && error.name ? error.name : "Error", message: message.slice(0, MESSAGE_CHARS), stack };
  }
  const record = formatDesktopCrashRecord(event);
  if (!record) return null;
  const [kind, ...facts] = record.split(" ");
  return { place: "desktop", name: kind.replace(/^event=/, ""), message: facts.join(" "), stack: [] };
}

/** Adds a failure to the queue. Synchronous: the process may be ending. A queue that is full takes no more. */
export function queueDesktopFailure(file, event) {
  const failure = desktopFailure(event);
  if (!failure) return false;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let size = 0;
    try { size = fs.statSync(file).size; } catch { /* no queue yet */ }
    const line = `${JSON.stringify(failure)}\n`;
    if (size + Buffer.byteLength(line) > FAILURE_QUEUE_MAX_BYTES) return false;
    fs.appendFileSync(file, line, { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

/** Sends what is queued and empties the queue. Whatever the server did not take stays for the next try. */
export async function sendQueuedFailures(file, post) {
  let lines;
  try { lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean); } catch { return 0; }
  let sent = 0;
  for (; sent < lines.length; sent++) {
    try {
      JSON.parse(lines[sent]);
    } catch {
      continue;
    }
    if (!(await post(lines[sent]).catch(() => false))) break;
  }
  try {
    // A failure queued while these were on their way was appended after them: it stays, whatever else is dropped.
    const left = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).slice(sent);
    if (!left.length) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, `${left.join("\n")}\n`, { mode: 0o600 });
  } catch { /* tried again at the next start */ }
  return sent;
}
