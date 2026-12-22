// Copyright (c) 2026 the Perseva authors.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { saveBotAttachment } from "./bot-attachment.ts";
import { folderPart, giveBotFile, RECEIVED_FOLDER } from "./bot-file-handoff.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function world() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "perseva-handoff-")));
  dirs.push(base);
  const giver = join(base, "workspaces", "giver"), receiver = join(base, "workspaces", "receiver"), elsewhere = join(base, "elsewhere");
  for (const dir of [giver, receiver, elsewhere]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(giver, "audit.html"), "<h1>Audit</h1>");
  writeFileSync(join(elsewhere, "secret.txt"), "not the giver's");
  const give = (path: string, more: { name?: string; from?: string } = {}) =>
    giveBotFile({ source: { path, roots: [giver] }, from: more.from ?? "SEO Expert", workspace: receiver, ...(more.name ? { name: more.name } : {}) });
  return { base, giver, receiver, elsewhere, give };
}

describe("a file one bot gives another", () => {
  it("lands in the receiver's own folder under received and the giver's name, whatever its type, readable by its owner only", async () => {
    const w = world();
    const given = await w.give(join(w.giver, "audit.html"));
    expect(given).toEqual({ path: join(w.receiver, RECEIVED_FOLDER, "SEO Expert", "audit.html"), name: "audit.html", bytes: 14 });
    expect(readFileSync(given.path, "utf8")).toBe("<h1>Audit</h1>");
    expect(statSync(given.path).mode & 0o777).toBe(0o600);
    expect(readFileSync(join(w.giver, "audit.html"), "utf8")).toBe("<h1>Audit</h1>");
  });

  it("never replaces a file that is there: a second of the same name is numbered", async () => {
    const w = world();
    await w.give("audit.html");
    writeFileSync(join(w.giver, "audit.html"), "<h1>Second</h1>");
    const again = await w.give("audit.html");
    expect(again.name).toBe("audit (2).html");
    expect(readdirSync(join(w.receiver, RECEIVED_FOLDER, "SEO Expert")).sort()).toEqual(["audit (2).html", "audit.html"]);
    expect(readFileSync(join(w.receiver, RECEIVED_FOLDER, "SEO Expert", "audit.html"), "utf8")).toBe("<h1>Audit</h1>");
  });

  it("takes a name for the copy as a name only, and a giver's name as one folder", async () => {
    const w = world();
    const given = await w.give("audit.html", { name: "../../../etc/.hidden/final report?.html", from: "../Rover/.. & Co" });
    expect(given.path).toBe(join(w.receiver, RECEIVED_FOLDER, "Rover .. Co", "final report .html"));
    expect(folderPart("  ..  ", "teammate")).toBe("teammate");
    expect(folderPart("Ünïcode 名前.md", "file")).toBe("Ünïcode 名前.md");
    expect(folderPart("a/b\\c", "file")).toBe("a b c");
  });

  it("gives only the giver's own files", async () => {
    const w = world();
    await expect(w.give(join(w.elsewhere, "secret.txt"))).rejects.toMatchObject({ code: "outside_workspace" });
    await expect(w.give("missing.txt")).rejects.toMatchObject({ status: 404 });
    await expect(w.give("  ")).rejects.toMatchObject({ status: 400 });
    expect(existsSync(join(w.receiver, RECEIVED_FOLDER))).toBe(false);
  });

  it("puts nothing through a link the receiver left where its received folder should be", async () => {
    const w = world();
    symlinkSync(w.elsewhere, join(w.receiver, RECEIVED_FOLDER));
    await expect(w.give("audit.html")).rejects.toMatchObject({ status: 409 });
    expect(readdirSync(w.elsewhere)).toEqual(["secret.txt"]);

    const other = world();
    mkdirSync(join(other.receiver, RECEIVED_FOLDER));
    symlinkSync(other.elsewhere, join(other.receiver, RECEIVED_FOLDER, "SEO Expert"));
    await expect(other.give("audit.html")).rejects.toMatchObject({ status: 409 });
    expect(readdirSync(other.elsewhere)).toEqual(["secret.txt"]);
  });
});

describe("a copy that is not whole", () => {
  it("leaves nothing behind under any name, and what an earlier stopped copy left is cleared once it is old", async () => {
    const w = world();
    await w.give("audit.html");
    const folder = join(w.receiver, RECEIVED_FOLDER, "SEO Expert");
    expect(readdirSync(folder)).toEqual(["audit.html"]);
    const stale = join(folder, ".0b0e6f5e-3f0a-4a51-9d0c-1f2e3d4c5b6a.partial"), fresh = join(folder, ".1b0e6f5e-3f0a-4a51-9d0c-1f2e3d4c5b6a.partial");
    writeFileSync(stale, "half");
    writeFileSync(fresh, "half");
    utimesSync(stale, new Date(Date.now() - 2 * 3_600_000), new Date(Date.now() - 2 * 3_600_000));
    writeFileSync(join(w.giver, "notes.md"), "# Notes");
    await w.give("notes.md");
    expect(readdirSync(folder).sort()).toEqual([".1b0e6f5e-3f0a-4a51-9d0c-1f2e3d4c5b6a.partial", "audit.html", "notes.md"]);
  });

  it("gives nothing when the turn that asked has ended by the time the copy is whole", async () => {
    const w = world();
    await expect(giveBotFile({ source: { path: "audit.html", roots: [w.giver] }, from: "SEO Expert", workspace: w.receiver, stillWanted: () => false })).rejects.toMatchObject({ status: 409 });
    expect(readdirSync(join(w.receiver, RECEIVED_FOLDER, "SEO Expert"))).toEqual([]);
  });
});

describe("a file type the chat does not attach", () => {
  it("is refused with what to use instead", async () => {
    const w = world();
    await expect(saveBotAttachment({ path: "audit.html", roots: [w.giver] })).rejects.toMatchObject({ status: 415, message: expect.stringMatching(/show_html.*give_file/) });
    writeFileSync(join(w.giver, "tool.bin"), "x");
    await expect(saveBotAttachment({ path: "tool.bin", roots: [w.giver] })).rejects.toMatchObject({ status: 415, message: expect.stringMatching(/give_file/) });
  });
});
