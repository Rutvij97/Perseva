// Copyright (c) 2026 the Perseva authors.
// A file one bot hands another. A bot cannot write into a teammate's folder itself: in the bot box it sees only its own.
// The server copies the file into the receiving bot's own folder, under received/<giver>/, and says where it is.
import { randomUUID } from "node:crypto";
import { closeSync, constants, createWriteStream, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readlinkSync, realpathSync, rmSync } from "node:fs";
import { extname, join } from "node:path";
import { pipeline } from "node:stream/promises";

import { statusError } from "./attachments.ts";
import { openBotSource, type SaveBotAttachmentInput } from "./bot-attachment.ts";

export const RECEIVED_FOLDER = "received";
const SAME_NAME_MAX = 99;
const PARTIAL = /^\.[0-9a-f-]{36}\.partial$/;
const PARTIAL_KEPT_MS = 60 * 60_000;

/** One part of a path made from a name a bot chose: letters, digits, spaces, dots, dashes and underscores, never
 * hidden, never a way up or down the tree. */
export function folderPart(value: string, fallback: string): string {
  return value.normalize("NFKC").replace(/[^\p{L}\p{N}._ -]+/gu, " ").replace(/\s+/g, " ").trim().replace(/^[. ]+/, "").slice(0, 80).trim() || fallback;
}

const REFUSED = "Their received folder is not an ordinary folder, so nothing was put there.";

/** The receiving bot may rearrange its own folder while this runs, and a link left in a folder's place would send the
 * copy wherever it points. Every step is checked against the place the folder really is. */
function receivedDir(workspace: string, giver: string): string {
  const dir = join(workspace, RECEIVED_FOLDER, giver);
  for (const part of [join(workspace, RECEIVED_FOLDER), dir]) {
    const there = lstatSync(part, { throwIfNoEntry: false });
    if (there && !there.isDirectory()) throw statusError(409, REFUSED);
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const real = realpathSync(dir);
  if (real !== join(realpathSync(workspace), RECEIVED_FOLDER, giver)) throw statusError(409, REFUSED);
  return real;
}

/** The folder as the server holds it open. On Linux every later step names the open folder itself, so a link the
 * receiving bot puts in the folder's place while the copy runs changes nothing; elsewhere there is no bot box, and so no
 * bot that sees only this folder to play that trick. */
function held(dir: string): { base: string; close(): void } {
  const fd = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY | (constants.O_NOFOLLOW ?? 0));
  const close = () => closeSync(fd);
  if (process.platform !== "linux") return { base: dir, close };
  const base = `/proc/self/fd/${fd}`;
  let opened: string;
  try {
    opened = readlinkSync(base);
  } catch {
    // No /proc here (some containers): the folder is named by its path, as on other systems.
    return { base: dir, close };
  }
  if (opened === dir) return { base, close };
  close();
  throw statusError(409, REFUSED);
}

/** Half-written copies a stopped server left behind, once they are old enough that no copy can still be writing them. */
function sweepPartials(base: string, now: number): void {
  for (const name of readdirSync(base)) {
    if (!PARTIAL.test(name)) continue;
    try {
      if (now - lstatSync(join(base, name)).mtimeMs > PARTIAL_KEPT_MS) rmSync(join(base, name), { force: true });
    } catch { /* gone already */ }
  }
}

/** Gives the finished copy its name, never one that is taken: a second file of a name gets " (2)" before its ending. */
function publish(base: string, partial: string, wanted: string): string {
  const ending = extname(wanted), stem = wanted.slice(0, wanted.length - ending.length);
  for (let count = 1; count <= SAME_NAME_MAX; count++) {
    const name = count === 1 ? wanted : `${stem} (${count})${ending}`;
    try {
      linkSync(join(base, partial), join(base, name));
      return name;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  throw statusError(409, `There are already ${SAME_NAME_MAX} files of that name there. Give it another name.`);
}

export interface GivenFile { path: string; name: string; bytes: number }

/** Copies one of the giving bot's files into `workspace`, the receiving bot's own folder. Any type of file: it is not
 * served from there, only read by the bot that was given it. The copy is written under a hidden name and takes its
 * real one only when it is whole, so a copy cut short (the server stopped, the disk filled) never passes for the file.
 * `stillWanted` is asked once the copy is whole: a turn that ended meanwhile gives nothing. */
export async function giveBotFile(input: { source: Omit<SaveBotAttachmentInput, "name">; name?: string; from: string; workspace: string; stillWanted?: () => boolean }): Promise<GivenFile> {
  const file = await openBotSource(input.source);
  try {
    const asked = input.name?.trim().replace(/\\/g, "/").split("/").at(-1) ?? "";
    const giver = folderPart(input.from, "teammate");
    const folder = held(receivedDir(input.workspace, giver));
    const partial = `.${randomUUID()}.partial`;
    try {
      sweepPartials(folder.base, Date.now());
      const fd = openSync(join(folder.base, partial), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
      await pipeline(file.handle.createReadStream({ start: 0, autoClose: false }), createWriteStream("", { fd }));
      if (input.stillWanted && !input.stillWanted()) throw statusError(409, "This turn ended before the file was handed over, so nothing was given.");
      const name = publish(folder.base, partial, folderPart(asked || file.name, "file"));
      // The path as the receiving bot knows its folder, which a link above the data folder would make differ from the real one.
      return { path: join(input.workspace, RECEIVED_FOLDER, giver, name), name, bytes: file.bytes };
    } finally {
      rmSync(join(folder.base, partial), { force: true });
      folder.close();
    }
  } finally {
    await file.handle.close().catch(() => undefined);
  }
}
