import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { open, readdir, realpath, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { pageSignature, PageBundleError, readPageBundle } from "./bundle.ts";

// The real file system, wrapped so a test can change a folder at the moment it is listed.
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  return { ...real, open: vi.fn(real.open), readdir: vi.fn(real.readdir), realpath: vi.fn(real.realpath), stat: vi.fn(real.stat) };
});

const folder = () => realpathSync(mkdtempSync(join(tmpdir(), "psv-page-bundle-")));

describe("readPageBundle", () => {
  it("does not follow its folder swapped for a link while it is being read", async () => {
    const base = folder();
    const page = join(base, "page"), other = join(base, "other");
    mkdirSync(page);
    mkdirSync(other);
    writeFileSync(join(page, "index.html"), "<h1>Mine</h1>");
    writeFileSync(join(other, "index.html"), "<h1>Not mine</h1>");
    const list = vi.mocked(readdir), actual = list.getMockImplementation()!;
    list.mockImplementationOnce((async (...args: Parameters<typeof actual>) => {
      renameSync(page, join(base, "moved"));
      symlinkSync(other, page);
      return actual(...args);
    }) as typeof actual);
    const read = readPageBundle(page, [page]);
    await expect(read).rejects.toBeInstanceOf(PageBundleError);
    await expect(read).rejects.toThrow(/no index\.html/);
  });

  it("does not read a file through its folder swapped for a link after the check", async () => {
    const base = folder();
    const page = join(base, "page"), other = join(base, "other");
    mkdirSync(page);
    mkdirSync(other);
    writeFileSync(join(page, "index.html"), "<h1>Mine</h1>");
    writeFileSync(join(other, "index.html"), "<h1>Not mine</h1>");
    const opener = vi.mocked(open), actual = opener.getMockImplementation()!;
    opener.mockImplementationOnce((async (...args: Parameters<typeof actual>) => {
      renameSync(page, join(base, "moved"));
      symlinkSync(other, page);
      return actual(...args);
    }) as typeof actual);
    const read = readPageBundle(page, [page]);
    await expect(read).rejects.toBeInstanceOf(PageBundleError);
    await expect(read).rejects.toThrow(/no index\.html/);
  });

  it.skipIf(process.platform !== "linux")("does not read a file through its folder swapped during the open", async () => {
    const base = folder();
    const page = join(base, "page"), other = join(base, "other"), moved = join(base, "moved");
    mkdirSync(page);
    mkdirSync(other);
    writeFileSync(join(page, "index.html"), "<h1>Mine</h1>");
    writeFileSync(join(other, "index.html"), "<h1>Not mine</h1>");
    const swap = () => { renameSync(page, moved); symlinkSync(other, page); };
    const opener = vi.mocked(open), actualOpen = opener.getMockImplementation()!;
    const resolver = vi.mocked(realpath), actualRealpath = resolver.getMockImplementation()!;
    const stater = vi.mocked(stat), actualStat = stater.getMockImplementation()!;
    opener.mockImplementationOnce((async (...args: Parameters<typeof actualOpen>) => {
      swap();
      const handle = await actualOpen(...args);
      // Fallback path only (no /proc/self/fd): put back before the path is resolved, swapped again before the compare.
      resolver.mockImplementationOnce((async (...rest: Parameters<typeof actualRealpath>) => {
        unlinkSync(page);
        renameSync(moved, page);
        return actualRealpath(...rest);
      }) as typeof actualRealpath);
      stater.mockImplementationOnce((async (...rest: Parameters<typeof actualStat>) => {
        swap();
        return actualStat(...rest);
      }) as typeof actualStat);
      return handle;
    }) as typeof actualOpen);
    try {
      const read = readPageBundle(page, [page]);
      await expect(read).rejects.toBeInstanceOf(PageBundleError);
      await expect(read).rejects.toThrow(/no index\.html/);
    } finally {
      // The /proc/self/fd path never calls these, so drop any hooks left queued for later tests.
      resolver.mockReset();
      stater.mockReset();
    }
  });

  /** Runs `change` at the moment the page's nth file is opened, after every earlier check of it. */
  const atOpen = (nth: number, change: () => void) => {
    const opener = vi.mocked(open), actual = opener.getMockImplementation()!;
    for (let index = 1; index <= nth; index++) {
      opener.mockImplementationOnce((async (...args: Parameters<typeof actual>) => {
        if (index === nth) change();
        return actual(...args);
      }) as typeof actual);
    }
  };

  it("reads no more than the page's limit from a file that grew after its size was checked", async () => {
    const page = join(folder(), "page");
    mkdirSync(page);
    writeFileSync(join(page, "index.html"), "<h1>Mine</h1>");
    writeFileSync(join(page, "style.css"), "p{}");
    atOpen(2, () => writeFileSync(join(page, "style.css"), "x".repeat(5_000)));
    await expect(readPageBundle(page, [page], { bytes: 1_000, files: 10 })).rejects.toMatchObject({ status: 413 });
  });

  it.skipIf(process.platform === "win32")("skips a file swapped for a pipe after the check, without waiting on it", async () => {
    const page = join(folder(), "page");
    mkdirSync(page);
    writeFileSync(join(page, "index.html"), "<h1>Mine</h1>");
    writeFileSync(join(page, "style.css"), "p{}");
    atOpen(2, () => { unlinkSync(join(page, "style.css")); execFileSync("mkfifo", [join(page, "style.css")]); });
    const bundle = await readPageBundle(page, [page]);
    expect(bundle.files.map((file) => file.path)).toEqual(["index.html"]);
    expect(bundle.skipped).toEqual([{ path: "style.css", why: "link" }]);
  });

  it("records no video through its folder swapped for a link after the check", async () => {
    const base = folder();
    const page = join(base, "page"), other = join(base, "other");
    mkdirSync(join(page, "media"), { recursive: true });
    mkdirSync(other);
    writeFileSync(join(page, "index.html"), "<h1>Mine</h1>");
    writeFileSync(join(page, "media", "clip.mp4"), "mine");
    writeFileSync(join(other, "clip.mp4"), "not mine");
    atOpen(2, () => { renameSync(join(page, "media"), join(base, "moved")); symlinkSync(other, join(page, "media")); });
    const bundle = await readPageBundle(page, [page], undefined, { videos: true });
    expect(bundle.videos).toEqual({});
    expect(bundle.skipped).toEqual([{ path: "media/clip.mp4", why: "link" }]);
  });

  it("with exact roots, does not follow the root itself swapped for a link", async () => {
    const base = folder();
    const page = join(base, "page"), other = join(base, "other");
    mkdirSync(other);
    writeFileSync(join(other, "index.html"), "<h1>Not mine</h1>");
    symlinkSync(other, page);
    await expect(readPageBundle(page, [page], undefined, { exactRoots: true })).rejects.toMatchObject({ status: 403 });
  });
});

describe("pageSignature", () => {
  it("counts videos only for a page that carries them", async () => {
    // As the page's own source is named: the native realpath, which on Windows expands a short (8.3) temp path.
    const page = realpathSync.native(folder());
    writeFileSync(join(page, "index.html"), "<h1>Clip</h1>");
    writeFileSync(join(page, "clip.mp4"), "a");
    const plain = await pageSignature(page), withVideos = await pageSignature(page, { videos: true });
    writeFileSync(join(page, "clip.mp4"), "ab");
    expect(await pageSignature(page)).toBe(plain);
    expect(await pageSignature(page, { videos: true })).not.toBe(withVideos);
  });
});
