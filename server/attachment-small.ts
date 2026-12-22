// A small copy of a chat picture, made the first time one is asked for and kept beside the attachments. A chat of
// full-size pictures cost a phone megabytes per picture; the copy is what the chat shows, and the original stays what
// the viewer and Download give. Anything that cannot be made small (no library on this install, a damaged or animated
// picture, a copy that would be no smaller) answers null, and the caller sends the original.
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type Sharp from "sharp";
import { DATA_DIR } from "./config.ts";
import { nativeRequire } from "./data/engine.ts";

export const SMALL_DIR = join(DATA_DIR, "attachment-small");
/** The longest side, in pixels: a chat tile on a phone with a dense screen. */
export const SMALL_EDGE = 960;
/** Below this an original is sent as it is. */
export const SMALL_FROM_BYTES = 150 * 1024;
const SMALL_NAME = /^[A-Za-z0-9-]+\.(?:png|jpg|webp)$/;
/** Pictures larger than this many pixels are not decoded: a tiny file can declare an enormous canvas. */
const MAX_PIXELS = 80_000_000;

export interface SmallCopy { bytes: Buffer; mime: "image/webp" }
export type Shrink = (bytes: Buffer) => Promise<Buffer>;

let shrinker: Promise<Shrink | null> | undefined;
function loadShrink(): Promise<Shrink | null> {
  shrinker ??= Promise.resolve().then(() => {
    // A native library, found beside the server like its others and never bundled into it. An install without it
    // (a desktop app that does not stage it) sends originals.
    const sharp = nativeRequire()("sharp") as typeof Sharp;
    // One picture at a time on one thread: a server with a single processor keeps answering chat meanwhile.
    sharp.concurrency(1);
    sharp.cache(false);
    return async (bytes: Buffer) => {
      const picture = sharp(bytes, { limitInputPixels: MAX_PIXELS });
      // A still copy of a moving picture would show its first frame only.
      if (((await picture.metadata()).pages ?? 1) > 1) throw new Error("animated");
      return picture.rotate()
        .resize({ width: SMALL_EDGE, height: SMALL_EDGE, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
    };
  }).catch(() => null);
  return shrinker;
}

const making = new Map<string, Promise<SmallCopy | null>>();
/** Names whose copy could not be made or would not be smaller, so they are not tried on every scroll. */
const asOriginal = new Set<string>();
let line: Promise<unknown> = Promise.resolve();
/** Originals held in memory while they wait their turn. Past this, a picture is sent as it is. */
const MAX_WAITING_BYTES = 96 * 1024 * 1024;
let waitingBytes = 0;
/** Originals deleted while their copy was being made. */
const droppedWhileMaking = new Set<string>();

const smallPath = (name: string) => join(SMALL_DIR, `${name}.webp`);

/** A kept copy, read only when it is an ordinary file of a copy's size: never through a link left in the folder, and
 * never waiting on a pipe put there. Opened as server/attachments.ts opens an original. */
function keptCopy(name: string, originalBytes: number): Buffer | null {
  let fd: number | undefined;
  try {
    const path = smallPath(name);
    if (!lstatSync(path).isFile()) return null;
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size === 0 || stat.size >= originalBytes) return null;
    return readFileSync(fd);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** `name` is an attachment's own generated filename and `bytes` its content, both already read by the caller. */
export function smallCopy(name: string, bytes: Buffer, shrink?: Shrink): Promise<SmallCopy | null> {
  if (!SMALL_NAME.test(name) || bytes.byteLength < SMALL_FROM_BYTES || asOriginal.has(name)) return Promise.resolve(null);
  const kept = keptCopy(name, bytes.byteLength);
  if (kept) return Promise.resolve({ bytes: kept, mime: "image/webp" });
  // Every ask holds its own read of the original while it waits, a second ask for the same picture included.
  if (waitingBytes + bytes.byteLength > MAX_WAITING_BYTES) return Promise.resolve(null);
  waitingBytes += bytes.byteLength;
  const running = making.get(name);
  if (running) return running.finally(() => { waitingBytes -= bytes.byteLength; });
  const turn = () => make(name, bytes, shrink);
  const made = (line = line.then(turn, turn)) as Promise<SmallCopy | null>;
  making.set(name, made);
  void made.finally(() => {
    waitingBytes -= bytes.byteLength;
    making.delete(name);
    droppedWhileMaking.delete(name);
  });
  return made;
}

async function make(name: string, bytes: Buffer, given?: Shrink): Promise<SmallCopy | null> {
  const shrink = given ?? await loadShrink();
  if (!shrink) return null;
  try {
    const small = await shrink(bytes);
    if (small.byteLength >= bytes.byteLength * 0.8) {
      asOriginal.add(name);
      return null;
    }
    if (droppedWhileMaking.has(name)) return null;
    mkdirSync(SMALL_DIR, { recursive: true, mode: 0o700 });
    const part = join(SMALL_DIR, `.${randomUUID()}.part`);
    writeFileSync(part, small, { mode: 0o600 });
    renameSync(part, smallPath(name));
    return { bytes: small, mime: "image/webp" };
  } catch {
    asOriginal.add(name);
    return null;
  }
}

/** With the original gone its copy goes too. */
export function dropSmallCopies(names: readonly string[]): void {
  for (const name of names) {
    asOriginal.delete(name);
    if (making.has(name)) droppedWhileMaking.add(name);
    if (SMALL_NAME.test(name)) rmSync(smallPath(name), { force: true });
  }
}
