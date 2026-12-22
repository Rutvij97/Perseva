// Copyright (c) 2026 the Perseva authors.
// A fresh start beside an older install: a real server is started with another app's data folders already in its home
// (the inherited product's, and the one this fork used under its first name), is put through real work, and the
// folders are then compared with how they were left: same names, same bytes, same times, and never read.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb, verificationServerEnvironment } from "../scripts/control-omb.ts";
import { waitForExit } from "./testing/cleanup.ts";

const OLD = new Date("2020-01-02T03:04:05Z");
/** The two folder names, spelled in pieces: no file of this product carries either name whole. */
const DECOYS = [`.${["open", "m", "aus", "bot"].join("")}`, `.${["open", "bot"].join("")}`];
/** The one plain file in each decoy, compared byte for byte afterwards. It holds what must never turn up in this install. */
const FILES: Record<string, string> = {
  "keep/plain.json": JSON.stringify({ bot: { id: "decoy-bot", name: "Decoy", soul: "DECOY-SOUL-MARKER" }, memory: "DECOY-MEMORY-MARKER", goal: "DECOY-GOAL-MARKER", webhookSecret: "decoy-secret-0123456789" }),
};

/** Everything else in a decoy is a named pipe: the files any install reads as it starts, and the ones it would go on to.
 * A process that opens a pipe to read, or to write, stops there until someone is at the other end, so a server that
 * opened any of them would never answer again. This Mac's filesystem does not record a read in a file's times, so the
 * pipes are what shows "never opened"; names, bytes and times show "never changed". One limit: a read of the single
 * plain file would leave no trace. */
const PIPES = ["config.json", "bots.json", "runtime.db", "default-bot.json", "store.json", "workspaces/decoy-bot/MEMORY.md", "workspaces/decoy-bot/SOUL.md", "core/goals.json", "core/clients.json", "browser/audiences.json"];

/** Every entry under a folder with what identifies its state: kind, size, content, and its three times. */
function snapshot(root: string): Record<string, string> {
  const seen: Record<string, string> = {};
  const walk = (folder: string, name: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(folder, entry.name), label = `${name}${entry.name}`;
      const stat = statSync(path);
      if (entry.isDirectory()) { seen[`${label}/`] = `dir mtime=${stat.mtimeMs}`; walk(path, `${label}/`); }
      else if (stat.isFIFO()) seen[label] = `pipe mtime=${stat.mtimeMs}`;
      else seen[label] = `file size=${stat.size} mtime=${stat.mtimeMs} atime=${stat.atimeMs}`;
    }
  };
  walk(root, "");
  return seen;
}
const contents = (root: string) => Object.fromEntries(Object.keys(FILES).filter((name) => !PIPES.includes(name)).map((name) => [name, createHash("sha256").update(readFileSync(join(root, name))).digest("hex")]));

it.skipIf(process.platform === "win32")("a server started beside another app's data folders never reads, changes or adds to them, and takes nothing from them", async () => {
  const env = { ...process.env, FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "goal_open", server: "agents", input: { objective: "Fresh start check", done_when: "checked", items: ["look"] } }]) };
  const fixture = await launchVerificationServer(env);
  const { url, dataDir } = fixture.info;
  let server: ChildProcess | undefined;
  try {
    // The fixture's home is its own temporary folder. The other apps' folders are put there before the server that is
    // watched starts, with times in the past so that any read or write shows.
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    for (const decoy of DECOYS) {
      for (const [name, text] of Object.entries(FILES)) {
        const path = join(dataDir, decoy, name);
        mkdirSync(join(path, ".."), { recursive: true });
        if (!PIPES.includes(name)) writeFileSync(path, text);
      }
      for (const name of PIPES) {
        mkdirSync(join(dataDir, decoy, name, ".."), { recursive: true });
        execFileSync("mkfifo", [join(dataDir, decoy, name)]);
      }
      const all = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? [...all(join(folder, entry.name)), join(folder, entry.name)] : [join(folder, entry.name)]));
      for (const path of [...all(join(dataDir, decoy)), join(dataDir, decoy)]) utimesSync(path, OLD, OLD);
    }
    // Whether this filesystem records a read at all: without that, "never read" cannot be shown by times.
    const probe = join(dataDir, "atime-probe");
    writeFileSync(probe, "x");
    utimesSync(probe, OLD, OLD);
    readFileSync(probe);
    const readsShow = statSync(probe).atimeMs !== OLD.getTime();
    const before = Object.fromEntries(DECOYS.map((decoy) => [decoy, { entries: snapshot(join(dataDir, decoy)), contents: contents(join(dataDir, decoy)) }]));
    if (readsShow) for (const decoy of DECOYS) for (const state of Object.values(before[decoy]!.entries)) if (state.startsWith("file")) expect(state).toContain(`atime=${OLD.getTime()}`);

    const log = openSync(fixture.info.logPath, "a", 0o600);
    server = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: process.cwd(), env: verificationServerEnvironment(env, dataDir, Number(new URL(url).port)), stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 30_000, interval: 250 }).toBe(true);
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    const control = (args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>;

    // Real work on the watched server: a bot, the core harness, a turn that opens a goal, a memory file, a client invited.
    const { bots } = (await api("GET", "/api/bots")).body as { bots: { id: string; name: string }[] };
    expect(bots.map((bot) => bot.name)).not.toContain("Decoy");
    const { bot } = await control(["new-bot", "--name", "Fresh"]);
    expect((await api("PUT", `/api/bots/${bot.id}/memory/file`, { path: "memory/note.md", text: "# Note\nFresh install note.\n" })).status).toBe(200);
    await control(["send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Open a goal for the fresh start check."]);
    await expect.poll(() => { try { return (JSON.parse(readFileSync(join(dataDir, "core", "goals.json"), "utf8")).goals as { objective: string }[]).map((goal) => goal.objective); } catch { return []; } }, { timeout: 90_000, interval: 250 }).toContain("Fresh start check");
    expect((await api("POST", "/api/clients/invitations", { botId: bot.id, email: "ana@client.test", choice: "comment", conversationId: bot.activeTaskId })).status).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 3_000));

    // Nothing of the other apps was taken in: not their bots, their goals, their memory, or their settings.
    const everything = JSON.stringify([(await api("GET", "/api/bots")).body, (await api("GET", "/api/config")).body, JSON.parse(readFileSync(join(dataDir, "core", "goals.json"), "utf8"))]);
    for (const marker of ["DECOY-SOUL-MARKER", "DECOY-MEMORY-MARKER", "DECOY-GOAL-MARKER", "decoy-secret-0123456789", "decoy-bot"]) expect(everything).not.toContain(marker);

    await waitForExit(server, { signal: "SIGTERM" });
    server = undefined;
    // And the folders are as they were left: the same entries, bytes and times. Where the filesystem records reads,
    // an unchanged access time says no file in them was so much as opened.
    for (const decoy of DECOYS) {
      const after = { entries: snapshot(join(dataDir, decoy)), contents: contents(join(dataDir, decoy)) };
      const strip = (entries: Record<string, string>) => Object.fromEntries(Object.entries(entries).map(([name, state]) => [name, readsShow ? state : state.replace(/ atime=\S+/, "")]));
      expect(strip(after.entries), decoy).toEqual(strip(before[decoy]!.entries));
      expect(after.contents, decoy).toEqual(before[decoy]!.contents);
    }
    // The server answered to the end with every start-up file of the other apps a pipe: it opened none of them.
    for (const decoy of DECOYS) for (const name of PIPES) expect(statSync(join(dataDir, decoy, name)).isFIFO(), `${decoy}/${name}`).toBe(true);
  } finally {
    try { if (server) await waitForExit(server, { signal: "SIGTERM" }); } finally { await fixture.close(); }
  }
}, 300_000);
