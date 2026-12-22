import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { dropSmallCopies, SMALL_DIR, SMALL_EDGE, smallCopy } from "./attachment-small.ts";

const names: string[] = [];
const fresh = (ext = "png") => {
  const name = `small-test-${randomBytes(6).toString("hex")}.${ext}`;
  names.push(name);
  return name;
};
afterEach(() => dropSmallCopies(names.splice(0)));

/** A picture that does not compress to nothing: noise, 2000 by 1500. */
const picture = () => sharp(randomBytes(2000 * 1500 * 3), { raw: { width: 2000, height: 1500, channels: 3 } }).png().toBuffer();

describe("a chat picture's small copy", () => {
  it("is a smaller WebP no wider than the chat needs, kept for the next ask and removed with its original", async () => {
    const name = fresh();
    const original = await picture();
    const small = await smallCopy(name, original);
    expect(small?.mime).toBe("image/webp");
    expect(small!.bytes.byteLength).toBeLessThan(original.byteLength / 2);
    const meta = await sharp(small!.bytes).metadata();
    expect(meta.format).toBe("webp");
    expect(Math.max(meta.width!, meta.height!)).toBe(SMALL_EDGE);
    expect(existsSync(join(SMALL_DIR, `${name}.webp`))).toBe(true);

    // the kept copy answers without making it again
    const again = await smallCopy(name, original, async () => { throw new Error("made twice"); });
    expect(again!.bytes.equals(small!.bytes)).toBe(true);

    dropSmallCopies([name]);
    expect(existsSync(join(SMALL_DIR, `${name}.webp`))).toBe(false);
  });

  it("makes one copy when the same picture is asked for twice at once", async () => {
    const name = fresh();
    const original = await picture();
    let made = 0;
    const shrink = async (bytes: Buffer) => { made += 1; return bytes.subarray(0, 1000); };
    const [a, b] = await Promise.all([smallCopy(name, original, shrink), smallCopy(name, original, shrink)]);
    expect(made).toBe(1);
    expect(a!.bytes.byteLength).toBe(1000);
    expect(b).toBe(a);
  });

  it("answers with nothing, so the original is sent, for a small file, an animation, a damaged picture or a copy no smaller", async () => {
    const big = Buffer.alloc(400 * 1024, 7);
    expect(await smallCopy(fresh(), Buffer.alloc(10 * 1024))).toBeNull();
    expect(await smallCopy(fresh("gif"), big)).toBeNull();
    expect(await smallCopy("../escape.png", big)).toBeNull();

    const damaged = fresh();
    expect(await smallCopy(damaged, big)).toBeNull();
    // not tried again on every scroll
    expect(await smallCopy(damaged, big, async () => Buffer.alloc(10))).toBeNull();

    const same = fresh();
    expect(await smallCopy(same, big, async (bytes) => bytes)).toBeNull();
    expect(existsSync(join(SMALL_DIR, `${same}.webp`))).toBe(false);
    rmSync(join(SMALL_DIR, `${damaged}.webp`), { force: true });
  });
  it("sends a moving picture as it is: a still copy would show one frame", async () => {
    const frames = Buffer.concat([randomBytes(600 * 400 * 3), randomBytes(600 * 400 * 3)]);
    const moving = await sharp(frames, { raw: { width: 600, height: 800, channels: 3, pageHeight: 400 } }).webp({ lossless: true }).toBuffer();
    expect((await sharp(moving).metadata()).pages).toBe(2);
    const name = fresh("webp");
    expect(await smallCopy(name, moving)).toBeNull();
    expect(existsSync(join(SMALL_DIR, `${name}.webp`))).toBe(false);
  });

  it("keeps no copy of a picture deleted while its copy was being made", async () => {
    const name = fresh();
    const original = await picture();
    let finish!: (bytes: Buffer) => void;
    const making = smallCopy(name, original, () => new Promise<Buffer>((resolve) => { finish = resolve; }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    dropSmallCopies([name]);
    finish(Buffer.alloc(1_000, 1));
    expect(await making).toBeNull();
    expect(existsSync(join(SMALL_DIR, `${name}.webp`))).toBe(false);
  });

  it("never reads a kept copy through a link left in its folder", async () => {
    const name = fresh();
    const original = await picture();
    mkdirSync(SMALL_DIR, { recursive: true });
    const elsewhere = join(SMALL_DIR, `.${name}.elsewhere`);
    writeFileSync(elsewhere, "not a picture");
    symlinkSync(elsewhere, join(SMALL_DIR, `${name}.webp`));
    try {
      const small = await smallCopy(name, original, async () => Buffer.alloc(2_000, 7));
      expect(small?.bytes.equals(Buffer.alloc(2_000, 7))).toBe(true);
    } finally {
      rmSync(elsewhere, { force: true });
    }
  });

  it("sends originals once too many are waiting for their copy, and takes them again when the line clears", async () => {
    const big = Buffer.alloc(40 * 1024 * 1024, 3);
    const release: Array<() => void> = [];
    const slow = () => new Promise<Buffer>((resolve) => { release.push(() => resolve(Buffer.alloc(1_000, 1))); });
    const first = smallCopy(fresh(), big, slow);
    const second = smallCopy(fresh(), big, slow);
    expect(await smallCopy(fresh(), big, slow)).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    release.shift()!();
    expect(await first).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    release.shift()!();
    expect(await second).not.toBeNull();
    expect(await smallCopy(fresh(), big, async () => Buffer.alloc(1_000, 1))).not.toBeNull();
  });
});
