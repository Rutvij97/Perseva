// A page's files, read from inside the bot's own folders only: the path is resolved and every file re-checked with
// realpath containment, symlinks out of the folder are skipped, and hidden files and folders (.git, .env) never go.
// Everything left out is named to the bot, except the secret folder, which a page never mentions.
import { type BigIntStats, constants } from "node:fs";
import { type FileHandle, lstat, open, readdir, readlink, realpath, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { PAGE_FILE_EXTENSIONS, PAGE_MAX_BYTES, PAGE_MAX_FILES } from "../../shared/published-page.ts";
import { guestWorkspaceToHost } from "../bot-attachment.ts";
import { VM_WORKSPACE_GUEST } from "../container-computer.ts";
import { inSecretFolder, SECRET_FILE_REFUSAL } from "../secret-folder.ts";

export interface PageFile {
  path: string;
  data: Buffer;
}
/** A video beside a chat page's index.html, kept where it is on disk: never read into memory or copied. The identity
 * is what lets the page's files route refuse a file that was replaced after the page was shown. BigInt stat fields as text,
 * since inode numbers can pass 2^53. */
export interface PageVideo {
  file: string;
  bytes: number;
  dev: string;
  ino: string;
  mtimeNs: string;
}
/** Why a page left a file out, in the order the bot is told them. */
const SKIP_REASONS = ["type", "video", "name", "link", "deep", "packages", "hidden"] as const;
/** A file or folder (its path ends in "/") a page left out. */
export interface SkippedFile {
  path: string;
  why: (typeof SKIP_REASONS)[number];
}
export interface PageBundle {
  /** The file or folder published, canonical: the same source publishes to the same link again. */
  source: string;
  files: PageFile[];
  bytes: number;
  skipped: SkippedFile[];
  /** Only when asked for, by path in the folder: the pages Worker refuses video, so a published page leaves it out. */
  videos?: Record<string, PageVideo>;
}

const SKIPPED_FOLDERS = new Set(["node_modules", "__pycache__"]);
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._ ()+@-]{0,99}$/;

export class PageBundleError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const containedBy = (root: string, candidate: string) => {
  const suffix = relative(root, candidate);
  return suffix === "" || (suffix !== ".." && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix));
};
const servable = (name: string) => PAGE_FILE_EXTENSIONS.has(extname(name).slice(1).toLowerCase());
const isHtml = (name: string) => /^\.html?$/i.test(extname(name));
const isVideo = (name: string) => /^\.(?:mp4|webm|mov)$/i.test(extname(name));
/** A file or folder name a page can carry: a plain segment that does not end in a dot. */
const pageName = (name: string) => SEGMENT.test(name) && !name.endsWith(".");
/** A file a page carries: one it can serve, and with `videos`, a video. */
const carried = (name: string, videos?: boolean) => servable(name) || Boolean(videos && isVideo(name));

async function canonicalRoots(roots: readonly string[]): Promise<string[]> {
  const found = await Promise.all(roots.map(async (root) => {
    try {
      const canonical = await realpath(root);
      return (await stat(canonical)).isDirectory() ? canonical : null;
    } catch {
      return null;
    }
  }));
  return found.filter((root): root is string => root !== null);
}

/** The file or folder at `requested` (absolute, or relative to one of `roots`) and the root holding it. */
async function locate(requested: string, roots: readonly string[], exactRoots = false): Promise<{ target: string; root: string }> {
  const trimmed = requested.trim();
  if (!trimmed) throw new PageBundleError("path is required: the .html file or the folder to publish.");
  // Exact roots are taken as written (already canonical): a root swapped for a link leaves its target outside them.
  const allowed = exactRoots ? [...roots] : await canonicalRoots(roots);
  const candidates = isAbsolute(trimmed) ? [resolve(trimmed)] : allowed.map((root) => resolve(root, trimmed));
  let outside = false;
  for (const candidate of candidates) {
    let target: string;
    try {
      target = await realpath(candidate);
    } catch {
      continue;
    }
    const root = allowed.find((each) => containedBy(each, target));
    if (root && inSecretFolder(target)) throw new PageBundleError(SECRET_FILE_REFUSAL, 403);
    if (root) return { target, root };
    outside = true;
  }
  if (outside) throw new PageBundleError("Only files in your working folder can be published. Save the page there first.", 403);
  throw new PageBundleError(`Nothing was found at ${trimmed}. Save the page in your working folder and pass its exact path.`, 404);
}

/** The canonical file or folder `requested` names inside `roots`: the key a page is remembered by. */
export async function pageSource(requested: string, roots: readonly string[]): Promise<string> {
  return (await locate(requested, roots)).target;
}

/** Whether a live page's folder is still one the bot may read: false once the bot is gone (no roots) or the folder is
 * outside its folders. A folder briefly missing still counts, so the refresh's own retry decides. */
export async function stillReadable(folder: string, roots: readonly string[] | null): Promise<boolean> {
  if (!roots?.length) return false;
  try {
    return (await pageSource(folder, roots)) === folder;
  } catch (error) {
    return error instanceof PageBundleError && error.status === 404;
  }
}

/** Where the open `handle` really is, as the kernel names it (Linux): no folder swapped around the open can fake it. */
const openedPath = (handle: FileHandle) => readlink(`/proc/self/fd/${handle.fd}`).catch(() => null);

/** `real` opened once, and used only when what was opened is one plain file inside `root` with no second name (a hard
 * link may be one that lives in another bot's folder). Its kind, size and identity all come from that open, so nothing
 * put there after an earlier check is what gets used: a link to another bot's file, a larger file, or a pipe that would
 * hold the read. On Linux the kernel names the opened file, so a folder on the way swapped for a link before, during or
 * after the open cannot hand over a file from elsewhere; other systems check that the path still resolves inside `root`
 * to the same file. Null when it is not such a file. */
async function openContained<T>(real: string, root: string, use: (handle: FileHandle, info: BigIntStats) => T | Promise<T>): Promise<T | null> {
  const handle = await open(real, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => null);
  if (!handle) return null;
  try {
    const info = await handle.stat({ bigint: true });
    return info.isFile() && info.nlink === 1n && (await openedInside(handle, real, root)) ? await use(handle, info) : null;
  } finally {
    await handle.close();
  }
}

/** The first `size` bytes of the open file, fewer when it has shrunk since: never more than was allowed for. */
async function readUpTo(handle: FileHandle, size: number): Promise<Buffer> {
  const data = Buffer.alloc(size);
  let got = 0;
  while (got < data.length) {
    const { bytesRead } = await handle.read(data, got, data.length - got, got);
    if (!bytesRead) break;
    got += bytesRead;
  }
  return data.subarray(0, got);
}

/** The file at `real` inside `root`: "large" when it is over `maxBytes`, null when it moved. */
const readContained = (real: string, root: string, maxBytes: number): Promise<Buffer | "large" | null> =>
  openContained<Buffer | "large">(real, root, (handle, info) => info.size > BigInt(maxBytes) ? "large" : readUpTo(handle, Number(info.size)));

async function openedInside(handle: FileHandle, real: string, root: string): Promise<boolean> {
  const inside = (path: string | null): path is string => path !== null && containedBy(root, path) && !inSecretFolder(path);
  const kernel = await openedPath(handle);
  if (kernel !== null) return inside(kernel);
  const [opened, now] = await Promise.all([handle.stat({ bigint: true }), realpath(real).catch(() => null)]);
  if (!inside(now)) return false;
  const there = await stat(now, { bigint: true });
  return there.dev === opened.dev && there.ino === opened.ino;
}

/**
 * A bot's file for the server itself to read (to hand to a model, say). The kind, the size and the bytes all come from
 * one open, so nothing put there after the check is what gets read: a link to another bot's file, a larger file, or a
 * pipe that would hold the read. `data` is null when the file is over `maxBytes` for its name; "moved" when what was
 * opened is not a file inside the bot's folders.
 */
export async function readBotFile(requested: string, folders: BotFolders, maxBytes: (target: string) => number): Promise<{ target: string; data: Buffer | null } | "folder" | "moved"> {
  const { roots, vmWorkspace } = await folders();
  const path = vmWorkspace ? guestWorkspaceToHost(requested, VM_WORKSPACE_GUEST, vmWorkspace) ?? requested : requested;
  const { target, root } = await locate(path, vmWorkspace ? [vmWorkspace, ...roots] : roots);
  const handle = await open(target, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => null);
  if (!handle) return "moved";
  try {
    const info = await handle.stat();
    if (info.isDirectory()) return "folder";
    // A second name for the file (a hard link) may be one that lives in another bot's folder.
    if (!info.isFile() || info.nlink > 1 || !(await openedInside(handle, target, root))) return "moved";
    if (info.size > maxBytes(target)) return { target, data: null };
    return { target, data: await readUpTo(handle, info.size) };
  } finally {
    await handle.close();
  }
}

/** The page at `requested`: one .html file (published as index.html), or a folder with index.html at its top. */
export async function readPageBundle(requested: string, roots: readonly string[], limits = { bytes: PAGE_MAX_BYTES, files: PAGE_MAX_FILES }, options: { videos?: boolean; exactRoots?: boolean } = {}): Promise<PageBundle> {
  const { target, root } = await locate(requested, roots, options.exactRoots);
  const info = await stat(target);
  if (info.isFile()) {
    if (!isHtml(target)) throw new PageBundleError("A single file must be an .html page. For anything else, publish a folder with an index.html.");
    if (info.size > limits.bytes) throw new PageBundleError(`The page is ${info.size} bytes; a page can be at most ${limits.bytes}.`, 413);
    const data = await readContained(target, root, limits.bytes);
    if (data === "large") throw new PageBundleError(`The page grew past ${limits.bytes} bytes, the most a page can be, while it was being read. Publish it again.`, 413);
    if (!data) throw new PageBundleError("The page moved while it was being read. Publish it again.");
    return { source: target, files: [{ path: "index.html", data }], bytes: data.byteLength, skipped: [] };
  }
  if (!info.isDirectory()) throw new PageBundleError("Publish an .html file or a folder.");
  const files: PageFile[] = [], skipped: SkippedFile[] = [], videos: Record<string, PageVideo> = {};
  let bytes = 0;
  const walk = async (folder: string, depth: number): Promise<void> => {
    for (const name of (await readdir(folder)).sort()) {
      const full = join(folder, name);
      if (inSecretFolder(full)) continue;
      const own = await lstat(full), path = relative(target, full).split(sep).join("/");
      if (name.startsWith(".")) { skipped.push({ path: own.isDirectory() ? `${path}/` : path, why: "hidden" }); continue; }
      // Every entry is resolved, not only links: a folder on the way swapped for a link while it is read resolves outside.
      const real = await realpath(full).catch(() => null);
      if (!real || !containedBy(root, real) || inSecretFolder(real)) { skipped.push({ path, why: "link" }); continue; }
      const entry = own.isSymbolicLink() ? await stat(real) : own;
      if (entry.isDirectory()) {
        const why = SKIPPED_FOLDERS.has(name) ? "packages" : depth >= 9 ? "deep" : !pageName(name) ? "name" : null;
        if (why) { skipped.push({ path: `${path}/`, why }); continue; }
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!carried(name, options.videos)) { skipped.push({ path, why: isVideo(name) ? "video" : "type" }); continue; }
      if (!pageName(name)) { skipped.push({ path, why: "name" }); continue; }
      if (isVideo(name)) {
        if (files.length + Object.keys(videos).length >= limits.files) throw new PageBundleError(`The folder has more than ${limits.files} files a page can hold. Publish a smaller folder.`, 413);
        // Its identity is that of the file opened and found inside the bot's folders, not of whatever the path names next.
        const identity = await openContained(real, root, (_handle, opened) => opened);
        if (!identity) { skipped.push({ path, why: "link" }); continue; }
        videos[path] = { file: real, bytes: Number(identity.size), dev: String(identity.dev), ino: String(identity.ino), mtimeNs: String(identity.mtimeNs) };
        continue;
      }
      if (files.length >= limits.files) throw new PageBundleError(`The folder has more than ${limits.files} files a page can hold. Publish a smaller folder.`, 413);
      // What is left of the page's allowance is all that is read, whatever size the file was a moment ago.
      const data = entry.size > limits.bytes - bytes ? "large" : await readContained(real, root, limits.bytes - bytes);
      if (data === "large") throw new PageBundleError(`The folder's files come to more than ${limits.bytes} bytes, a page's limit. Make the images smaller or leave some out.`, 413);
      if (!data) { skipped.push({ path, why: "link" }); continue; }
      bytes += data.byteLength;
      files.push({ path, data });
    }
  };
  await walk(target, 0);
  if (!files.some((file) => file.path === "index.html")) {
    throw new PageBundleError(`${basename(target)} has no index.html at its top. Name the main page index.html, then publish again.`);
  }
  return { source: target, files, bytes, skipped, ...(options.videos ? { videos } : {}) };
}

const NOTE_GROUPS = 4, NOTE_PATHS = 3;

function reason(file: SkippedFile): string {
  switch (file.why) {
    case "type": {
      const extension = extname(file.path).slice(1).toLowerCase();
      return extension ? `pages can't carry .${extension} files` : "pages can't carry files without an extension";
    }
    case "video": return "published pages can't carry video";
    case "name": return "names with characters a page can't hold";
    case "link": return "links a page can't follow";
    case "deep": return "nested too deep";
    case "packages": return "package and cache folders";
    case "hidden": return "hidden";
  }
}

const inWords = (parts: readonly string[]) => parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "";

/** One sentence for the bot naming what a page left out and why, grouped by reason; "" when nothing was. */
export function skippedNote(skipped: readonly SkippedFile[]): string {
  const groups = new Map<string, string[]>();
  for (const file of [...skipped].sort((a, b) => SKIP_REASONS.indexOf(a.why) - SKIP_REASONS.indexOf(b.why))) {
    const why = reason(file);
    groups.set(why, [...(groups.get(why) ?? []), file.path]);
  }
  const shown = [...groups].slice(0, NOTE_GROUPS);
  const parts = shown.map(([why, paths]) =>
    `${paths.slice(0, NOTE_PATHS).join(", ")}${paths.length > NOTE_PATHS ? ` and ${paths.length - NOTE_PATHS} more` : ""} (${why})`);
  const rest = skipped.length - shown.reduce((sum, [, paths]) => sum + paths.length, 0);
  if (rest) parts.push(`${rest} more`);
  return parts.length ? `Left out ${inWords(parts)}.` : "";
}

/** The bot's own folders for a turn, and its Local VM's workspace on this computer when it has one. */
export type BotFolders = () => Promise<{ roots: readonly string[]; vmWorkspace: string | null }>;

/** A chat page's bundle, videos included: readPageBundle within a bot's own folders; a path inside its Local VM's workspace means the same file here. */
export async function readBotPageBundle(requested: string, folders: BotFolders): Promise<PageBundle> {
  const { roots, vmWorkspace } = await folders();
  const path = vmWorkspace ? guestWorkspaceToHost(requested, VM_WORKSPACE_GUEST, vmWorkspace) ?? requested : requested;
  return readPageBundle(path, vmWorkspace ? [vmWorkspace, ...roots] : roots, undefined, { videos: true });
}

/** A file inside a bot's own folders (or its Local VM's workspace), by the same rules as a page: the `extract` tool's. */
export async function botFileSource(requested: string, folders: BotFolders): Promise<string> {
  const { roots, vmWorkspace } = await folders();
  const path = vmWorkspace ? guestWorkspaceToHost(requested, VM_WORKSPACE_GUEST, vmWorkspace) ?? requested : requested;
  return pageSource(path, vmWorkspace ? [vmWorkspace, ...roots] : roots);
}

/** A cheap fingerprint of a page's file or folder, by the same walk and filters as readPageBundle (hidden, secret, badly
 * named, unservable and linked-out files left out): each file's path, size and modified time. null when it is gone or no
 * longer at that real path. Videos count only with `videos`, as only a chat page carries them. A live page re-reads its
 * folder only when this changes. */
export async function pageSignature(source: string, options: { videos?: boolean } = {}, limit = PAGE_MAX_FILES * 4): Promise<string | null> {
  // A folder swapped for a link to somewhere else is not the folder the page was read from.
  if (await realpath(source).catch(() => null) !== source) return null;
  const info = await stat(source).catch(() => null);
  if (!info) return null;
  if (info.isFile()) return `${info.size}:${info.mtimeMs}`;
  if (!info.isDirectory()) return null;
  const parts: string[] = [];
  const walk = async (folder: string, depth: number): Promise<void> => {
    for (const name of (await readdir(folder).catch(() => [] as string[])).sort()) {
      if (parts.length >= limit) return;
      const full = join(folder, name);
      if (name.startsWith(".") || !pageName(name) || inSecretFolder(full)) continue;
      const own = await lstat(full).catch(() => null);
      const real = own?.isSymbolicLink() ? await realpath(full).catch(() => null) : full;
      if (!own || !real || !containedBy(source, real) || inSecretFolder(real)) continue;
      const entry = own.isSymbolicLink() ? await stat(real).catch(() => null) : own;
      if (entry?.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(name) && depth < 9) await walk(full, depth + 1);
      } else if (entry?.isFile() && carried(name, options.videos)) {
        parts.push(`${relative(source, full)}:${entry.size}:${entry.mtimeMs}`);
      }
    }
  };
  await walk(source, 0);
  return parts.join("\n");
}
