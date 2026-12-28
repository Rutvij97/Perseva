// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { JOB_COMMAND_MAX_CHARS, JOB_TOOLS, jobFiles, jobLine, jobReport, notOneCommand, offerText, ranFor, wakeText, type Job } from "./job.ts";

const job = (more: Partial<Job> = {}): Job => ({
  id: "j-1", botId: "b1", conversationId: "t1", command: "npm test", folder: "/work/site", timeoutS: 1800, status: "running", offeredAt: 1_000, startedAt: 2_000, ...more,
});

describe("what can be left running", () => {
  it.each([
    "npm test", "  pnpm build --filter web  ", "python3 train.py --epochs 40", "NODE_ENV=test npm run e2e", "./scripts/deploy.sh staging",
    "grep -r \"a|b; c\" src", "echo 'it costs $5 (five) & more'", "make -j8 all", "node build.js --out=${HOME}/out", "curl -fsSL https://example.com/file.zip -o file.zip",
    "ffmpeg -i in.mov -vf scale=1280:-2 out.mp4", "sleep 75",
  ])("one command: %s", (command) => {
    expect(notOneCommand(command)).toBeNull();
  });

  it.each([
    ["two commands", "npm install && npm test"], ["two commands", "npm test; echo done"], ["a pipe", "npm test | tee out.txt"], ["a redirect", "npm test > out.txt"],
    ["an input redirect", "wc -l < data.csv"], ["its own backgrounding", "npm test &"], ["a command inside it", "echo $(rm -rf ~)"], ["a command inside it", "echo `whoami`"],
    ["a command inside quotes", "echo \"today is $(date)\""], ["a subshell", "(cd web && npm test)"], ["a group", "{ npm test; }"], ["a second line", "npm test\nrm -rf /"],
    ["a process substitution", "diff <(ls a) <(ls b)"], ["an unclosed variable", "echo ${HOME"],
  ])("refuses %s: %s", (_what, command) => {
    expect(notOneCommand(command)).toContain("one command");
  });

  it("refuses nothing to run, a quote left open, a comment, a shell builtin, and a command too long to read", () => {
    expect(notOneCommand("   ")).toBe("command is empty.");
    expect(notOneCommand("echo 'unclosed")).toContain("never closed");
    expect(notOneCommand("npm test # the slow ones")).toContain("comment");
    for (const builtin of ["cd web", "exec node x.js", "source env.sh", "eval ls", "wait", "FOO=1 cd web"]) expect(notOneCommand(builtin), builtin).toContain("shell builtin");
    expect(notOneCommand(`echo ${"x".repeat(JOB_COMMAND_MAX_CHARS)}`)).toContain("script file");
    // A # that is part of a word is no comment.
    expect(notOneCommand("curl https://example.com/page#top")).toBeNull();
  });
});

describe("the line the bot runs", () => {
  it("leaves the command standing by itself behind nohup, with its output, exit code and process id in the conversation's folder", () => {
    expect(jobLine(job())).toBe("trap '' HUP; ( nohup npm test > '/work/site/.perseva-jobs/j-1.log' 2>&1; echo $? > '/work/site/.perseva-jobs/j-1.exit' ) > /dev/null 2>&1 < /dev/null & echo $! > '/work/site/.perseva-jobs/j-1.pid'");
    expect(jobFiles("/work/site/", "j-1")).toEqual({ dir: "/work/site/.perseva-jobs", log: "/work/site/.perseva-jobs/j-1.log", exit: "/work/site/.perseva-jobs/j-1.exit", pid: "/work/site/.perseva-jobs/j-1.pid" });
  });

  it("enters another folder first when asked, and quotes a path however it is spelt", () => {
    expect(jobLine(job({ cwd: "/work/site/web app" }))).toMatch(/^trap '' HUP; \( cd '\/work\/site\/web app' 2> '\/work\/site\/\.perseva-jobs\/j-1\.log' && nohup npm test > /);
    expect(jobLine(job({ cwd: "/work/site" }))).toMatch(/^trap /);
    expect(jobLine(job({ folder: "/work/it's here" }))).toContain("> '/work/it'\\''s here/.perseva-jobs/j-1.log' 2>&1");
  });

  it("is handed to the bot with what to do next, and what not to", () => {
    const said = offerText(job({ status: "offered" }));
    expect(said).toContain("Run exactly this line with your shell tool, unchanged:");
    expect(said).toContain(jobLine(job()));
    expect(said).toContain("You are woken with its result when it ends");
    expect(said).toContain("do not wait for it, sleep, or check it in a loop");
  });
});

describe("where a job stands", () => {
  it("says how long it has run and what it last printed", () => {
    expect(jobReport(job(), "compiling 14 of 60\n", 2_000 + 5 * 60_000)).toBe("Job j-1 (npm test) has been running for 5 min.\nLast output:\ncompiling 14 of 60");
    expect(jobReport(job(), "  ", 62_000)).toBe("Job j-1 (npm test) has been running for 60 s.\nIt has printed nothing.");
    expect(jobReport(job({ status: "offered" }), "", 5_000)).toContain("has not been started");
  });

  it("says how it ended: done, failed, stopped, out of time, or gone with nothing written", () => {
    const ended = (more: Partial<Job>) => jobReport(job({ finishedAt: 2_000 + 90_000, ...more }), "", 9e9);
    expect(ended({ status: "finished", exitCode: 0 })).toBe("Job j-1 (npm test) finished (exit code 0) after 2 min.\nIt has printed nothing.");
    expect(ended({ status: "finished", exitCode: 2 })).toContain("failed (exit code 2)");
    expect(ended({ status: "killed" })).toContain("was stopped before it ended");
    expect(ended({ status: "timed_out" })).toContain("was stopped at its time limit of 30 min; its outcome is unknown, so check what it changed before running it again");
    expect(ended({ status: "lost" })).toContain("left no exit code; its outcome is unknown");
  });

  it("words a length of time for a person", () => {
    expect([0, 89_000, 90_000, 89 * 60_000, 200 * 60_000].map(ranFor)).toEqual(["0 s", "89 s", "2 min", "89 min", "3 h 20 min"]);
  });

  it("wakes the bot in the host's own name, never the person's", () => {
    const said = wakeText(["Job j-1 (npm test) finished (exit code 0) after 2 min.", "Job j-2 (make) failed (exit code 2) after 9 min."]);
    expect(said.startsWith("[Perseva: background work you started has ended. This is not a message from the person.]")).toBe(true);
    expect(said).toContain("Job j-1");
    expect(said).toContain("Job j-2");
    expect(said.endsWith("Carry on with the work this was for.")).toBe(true);
  });
});

describe("the tools", () => {
  it("are two: one to leave a command running, one to look at it or stop it", () => {
    expect(JOB_TOOLS.map((tool) => tool.name)).toEqual(["run_command", "job"]);
    const schema = (index: number) => JOB_TOOLS[index]!.inputSchema as { required: string[]; properties: Record<string, { enum?: string[] }> };
    expect(schema(0).required).toEqual(["command"]);
    expect(schema(1).properties.action!.enum).toEqual(["poll", "kill", "list"]);
  });
});
