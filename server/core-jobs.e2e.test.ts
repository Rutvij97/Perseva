// Copyright (c) 2026 the Perseva authors.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { jobFiles, jobLine, type Job } from "../core/jobs/job.ts";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { nodeJobPorts } from "./core-host/jobs.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { ledgerDay } from "./testing/ledger-day.ts";

const agents = (name: string, input: Record<string, unknown>) => ({ name, server: "agents", input });

async function world() {
  const dir = mkdtempSync(join(tmpdir(), "perseva-core-jobs-"));
  const release = join(mkdtempSync(join(tmpdir(), "perseva-core-jobs-release-")), "release");
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS_DIR: dir, FAKE_CLAUDE_RELEASE: release });
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const control = (args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>;
  const { bot } = (await api("POST", "/api/bots", { name: "Builder" })).body;
  const jobs = (): Job[] => {
    try { return JSON.parse(readFileSync(join(dataDir, "core", "jobs.json"), "utf8")).jobs; } catch { return []; }
  };
  const replies = async () => ((await api("GET", `/api/threads/${bot.threadId}/messages?limit=200`)).body.messages as any[]).filter((message) => message.role === "bot" && message.kind === "text").length;
  const dump = () => JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { prompt: unknown };
  const script = (turn: number, calls: unknown[]) => writeFileSync(join(dir, `${turn}.json`), JSON.stringify(calls));
  /** The engine's shell tool, played here: the line the bot was given, run as written. */
  const runLine = (job: Job) => void execFileSync("/bin/sh", ["-c", jobLine(job)], { cwd: job.folder, timeout: 10_000 });
  const ledger = () => {
    try { return readFileSync(join(dataDir, "core", "usage", `${ledgerDay()}.ndjson`), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { purpose: string }); } catch { return []; }
  };
  return { fixture, api, control, bot, jobs, replies, dump, script, runLine, ledger, dataDir, release };
}

it.skipIf(process.platform === "win32")("background-command-wakes: a command the bot leaves running wakes it with the result, with no message from the person", async () => {
  const w = await world();
  try {
    w.script(1, [agents("run_command", { command: "sh -c 'echo building; sleep 2; echo built 212 files'" })]);
    w.script(2, []);
    await w.control(["send", "--bot", w.bot.id, "--text", "Build the site and tell me when it is done."]);
    expect((await w.control(["wait", "--bot", w.bot.id, "--timeout", "60"])).status).toBe("settled");
    const before = await w.replies();

    const [job] = w.jobs();
    expect(job).toMatchObject({ status: "offered", botId: w.bot.id, conversationId: w.bot.threadId });
    expect(existsSync(job!.folder), "the conversation's own folder").toBe(true);
    w.runLine(job!);
    await expect.poll(() => w.jobs()[0]?.status, { timeout: hostTimeout(10_000), interval: 200 }).toBe("running");

    // Nobody writes anything. The command ends, and the bot's next turn starts by itself with what it left.
    await expect.poll(w.replies, { timeout: hostTimeout(30_000), interval: 250 }).toBe(before + 1);
    expect(w.jobs()[0]).toMatchObject({ status: "finished", exitCode: 0 });
    const given = JSON.stringify(w.dump().prompt);
    expect(given).toContain("background work you started has ended. This is not a message from the person.");
    expect(given).toContain("finished (exit code 0)");
    expect(given).toContain("built 212 files");
    await expect.poll(() => w.ledger().map((row) => row.purpose), { timeout: hostTimeout(10_000) }).toEqual(["job_wake"]);
    expect(readFileSync(jobFiles(job!.folder, job!.id).log, "utf8")).toBe("building\nbuilt 212 files\n");
  } finally {
    await w.fixture.close();
  }
}, hostTimeout(180_000));

it.skipIf(process.platform === "win32")("a goal waits for its command and goes on when it ends; a command still running when the server stops is ended", async () => {
  const w = await world();
  try {
    // The bot opens a goal, asks for the job, and is still in its turn (a step of its own) while its shell runs the line.
    w.script(1, [
      agents("goal_open", { objective: "Ship the site", done_when: "built and checked", items: ["build", "check"] }),
      agents("run_command", { command: "sleep 300" }),
      { name: "Bash", input: { command: "the line it was given" }, hold: true },
    ]);
    await w.control(["send", "--bot", w.bot.id, "--text", "Ship the site."]);
    await expect.poll(() => w.jobs().length, { timeout: hostTimeout(30_000), interval: 200 }).toBe(1);
    const [job] = w.jobs();
    w.runLine(job!);
    await expect.poll(() => w.jobs()[0]?.status, { timeout: hostTimeout(10_000), interval: 200 }).toBe("running");
    writeFileSync(w.release, "");
    const goals = () => JSON.parse(readFileSync(join(w.dataDir, "core", "goals.json"), "utf8")).goals as any[];
    await expect.poll(() => goals()[0]?.waitingOn?.kind, { timeout: hostTimeout(30_000), interval: 250 }).toBe("job");
    expect(goals()[0]).toMatchObject({ status: "waiting", waitingOn: { kind: "job", ref: job!.id } });
    const turnsSoFar = await w.replies();
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect(await w.replies(), "the goal takes no step while its command runs").toBe(turnsSoFar);

    const shell = Number(readFileSync(jobFiles(job!.folder, job!.id).pid, "utf8"));
    expect(nodeJobPorts.alive(shell)).toBe(true);
    await w.fixture.close();
    await expect.poll(() => nodeJobPorts.alive(shell), { timeout: hostTimeout(10_000), interval: 200 }).toBe(false);
  } finally {
    await w.fixture.close().catch(() => {});
  }
}, hostTimeout(180_000));
