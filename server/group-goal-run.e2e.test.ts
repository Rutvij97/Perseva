import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { freePortBlock } from "./testing/ports.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SERVER_DIR, "..");
const FAKE_CLAUDE = join(SERVER_DIR, "testing", "fake-claude-cli.ts");

let child: ChildProcess;
let home = "";
let stopScopedWorkerFinishGate = "";
let busyWorkerFinishGate = "";
let busyGoalFinishGate = "";
let routineGoalFinishGate = "";
let queueFinishGate = "";
let stopScopedLeadFinishGate = "";
let base = "";
let stderr = "";

const completeReplies = [
  [
    "Scout should verify the draft.\n<perseva-goal>{\"status\":\"continue\",",
    "\"next\":\"Scout\",\"instruction\":\"Verify the draft and report evidence\",\"detail\":\"Draft prepared\"}</perseva-goal>",
  ],
  "The draft is accurate and the cited evidence checks out.",
  "The verified draft is ready to ship.\n<perseva-goal>{\"status\":\"completed\",\"detail\":\"Draft produced and independently verified.\"}</perseva-goal>",
];

const loopReplies = Array.from({ length: 13 }, (_, index) =>
  index % 2 === 0
    ? `More work is needed.\n<perseva-goal>{"status":"continue","next":"Looper","instruction":"Try approach ${index / 2 + 1}","detail":"Still working"}</perseva-goal>`
    : `Approach ${Math.ceil(index / 2)} did not finish the task.`,
);

const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
};

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "omb-goal-run-"));
  stopScopedWorkerFinishGate = join(home, "stop-scoped-worker-finish");
  busyWorkerFinishGate = join(home, "busy-worker-finish");
  busyGoalFinishGate = join(home, "busy-goal-finish");
  routineGoalFinishGate = join(home, "routine-goal-finish");
  queueFinishGate = join(home, "queue-finish");
  stopScopedLeadFinishGate = join(home, "stop-scoped-lead-finish");
  writeFileSync(stopScopedLeadFinishGate, "allow initial goal delegation");
  const data = join(home, ".perseva");
  const staticDir = join(home, "static");
  mkdirSync(data, { recursive: true });
  mkdirSync(join(staticDir, "assets"), { recursive: true });
  writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>Goal run test</title>");
  writeFileSync(join(staticDir, "assets", "smoke.css"), "body{}");
  writeFileSync(join(data, "config.json"), JSON.stringify({
    instances: {
      complete: {
        driver: "claudeAgent",
        displayName: "Completing fixture",
        environment: {
          FAKE_CLAUDE_MODE: "happy",
          FAKE_CLAUDE_REPLIES: JSON.stringify(completeReplies),
          FAKE_CLAUDE_REPLY_STATE: join(home, "complete-replies.txt"),
        },
        config: { cli: FAKE_CLAUDE },
      },
      loop: {
        driver: "claudeAgent",
        displayName: "Looping fixture",
        environment: {
          FAKE_CLAUDE_MODE: "happy",
          FAKE_CLAUDE_REPLIES: JSON.stringify(loopReplies),
          FAKE_CLAUDE_REPLY_STATE: join(home, "loop-replies.txt"),
        },
        config: { cli: FAKE_CLAUDE },
      },
      crash: {
        driver: "claudeAgent",
        displayName: "Failing fixture",
        environment: { FAKE_CLAUDE_MODE: "exit-early" },
        config: { cli: FAKE_CLAUDE },
      },
      slow: {
        driver: "claudeAgent",
        displayName: "Queue fixture",
        environment: {
          FAKE_CLAUDE_MODE: "slow",
          FAKE_CLAUDE_SLOW_FINISH_GATE: queueFinishGate,
          FAKE_CLAUDE_REPLIES: JSON.stringify(["first response", "second response"]),
          FAKE_CLAUDE_REPLY_STATE: join(home, "slow-replies.txt"),
        },
        config: { cli: FAKE_CLAUDE },
      },
      busyGoal: {
        driver: "claudeAgent",
        displayName: "Busy goal fixture",
        environment: {
          FAKE_CLAUDE_MODE: "slow",
          FAKE_CLAUDE_SLOW_FINISH_GATE: busyGoalFinishGate,
          FAKE_CLAUDE_REPLIES: JSON.stringify([
            "The unrelated direct task is complete.",
            "The queued team goal is complete.\n<perseva-goal>{\"status\":\"completed\",\"detail\":\"Waited for the lead, then completed normally.\"}</perseva-goal>",
          ]),
          FAKE_CLAUDE_REPLY_STATE: join(home, "busy-goal-replies.txt"),
        },
        config: { cli: FAKE_CLAUDE },
      },
      busyWorkerLead: {
        driver: "claudeAgent",
        displayName: "Busy worker lead fixture",
        environment: {
          FAKE_CLAUDE_MODE: "happy",
          FAKE_CLAUDE_REPLIES: JSON.stringify([
            "I am delegating the research.\n<perseva-goal>{\"status\":\"continue\",\"next\":\"Busy specialist\",\"instruction\":\"Research the answer and report evidence\",\"detail\":\"Waiting for specialist research.\"}</perseva-goal>",
            "The specialist's evidence resolves the goal.\n<perseva-goal>{\"status\":\"completed\",\"detail\":\"Specialist research incorporated after their direct task finished.\"}</perseva-goal>",
          ]),
          FAKE_CLAUDE_REPLY_STATE: join(home, "busy-worker-lead-replies.txt"),
        },
        config: { cli: FAKE_CLAUDE },
      },
      busyWorker: {
        driver: "claudeAgent",
        displayName: "Busy worker fixture",
        environment: {
          FAKE_CLAUDE_MODE: "slow",
          FAKE_CLAUDE_SLOW_FINISH_GATE: busyWorkerFinishGate,
          FAKE_CLAUDE_REPLIES: JSON.stringify([
            "The unrelated direct research is complete.",
            "Evidence gathered for the coordinator.",
          ]),
          FAKE_CLAUDE_REPLY_STATE: join(home, "busy-worker-replies.txt"),
        },
        config: { cli: FAKE_CLAUDE },
      },
      stopScopedLead: {
        driver: "claudeAgent",
        displayName: "Stop-scoped lead fixture",
        environment: {
          FAKE_CLAUDE_MODE: "slow",
          FAKE_CLAUDE_SLOW_FINISH_GATE: stopScopedLeadFinishGate,
          FAKE_CLAUDE_REPLIES: JSON.stringify([
            "I am delegating this scheduled goal.\n<perseva-goal>{\"status\":\"continue\",\"next\":\"Delayed worker\",\"instruction\":\"Finish the scheduled analysis\",\"detail\":\"Waiting for the delayed worker.\"}</perseva-goal>",
            "This is unrelated direct work and should be stopped.",
            "The scheduled analysis is now complete.\n<perseva-goal>{\"status\":\"completed\",\"detail\":\"Scheduled goal survived the coordinator's direct Stop.\"}</perseva-goal>",
          ]),
          FAKE_CLAUDE_REPLY_STATE: join(home, "stop-scoped-lead-replies.txt"),
        },
        config: { cli: FAKE_CLAUDE },
      },
      stopScopedWorker: {
        driver: "claudeAgent",
        displayName: "Stop-scoped worker fixture",
        environment: {
          FAKE_CLAUDE_MODE: "background-result",
          FAKE_CLAUDE_FINISH_GATE: stopScopedWorkerFinishGate,
          FAKE_CLAUDE_REPLIES: JSON.stringify([
            "The worker's unrelated direct task completed naturally.",
            "Scheduled analysis returned to the coordinator.",
          ]),
          FAKE_CLAUDE_REPLY_STATE: join(home, "stop-scoped-worker-replies.txt"),
          FAKE_CLAUDE_TRANSIENTS: "1",
          FAKE_CLAUDE_STATE: join(home, "stop-scoped-worker-launches.txt"),
        },
        config: { cli: FAKE_CLAUDE },
      },
      directHang: {
        driver: "claudeAgent",
        displayName: "Direct hang fixture",
        environment: { FAKE_CLAUDE_MODE: "hang" },
        config: { cli: FAKE_CLAUDE },
      },
      routineGoal: {
        driver: "claudeAgent",
        displayName: "Routine goal fixture",
        environment: {
          FAKE_CLAUDE_MODE: "slow",
          FAKE_CLAUDE_SLOW_FINISH_GATE: routineGoalFinishGate,
          FAKE_CLAUDE_REPLIES: JSON.stringify([
            "The scheduled review is complete.\n<perseva-goal>{\"status\":\"completed\",\"detail\":\"Scheduled team review completed.\"}</perseva-goal>",
          ]),
          FAKE_CLAUDE_REPLY_STATE: join(home, "routine-goal-replies.txt"),
        },
        config: { cli: FAKE_CLAUDE },
      },
    },
  }));
  const port = await freePortBlock([0, 1]);
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
    cwd: ROOT,
    env: {
      ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: home,
      USERPROFILE: home,
      OMB_PORT: String(port),
      OMB_WEBHOOK_PORT: String(port + 1),
      OMB_STATIC_DIR: staticDir,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr!.on("data", (chunk) => (stderr += chunk));

  const deadline = Date.now() + 20_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}: ${stderr}`);
    try {
      if ((await fetch(`${base}/api/health`)).status === 200) break;
    } catch {
    }
    if (Date.now() >= deadline) throw new Error(`server never became healthy: ${stderr}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}, 30_000);

afterAll(async () => {
  if (child) await waitForExit(child, { signal: "SIGTERM" });
  if (home) await removeTempDir(home);
});

describe("a room's messages: the mode a send carries, and sends queued behind a running turn", () => {

  it("validates mode and binds it to the send id", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    const room = (await api("POST", "/api/groups", {
      name: "Mode checks",
      memberIds: [bot.id],
      setup: { bulletin: "", defaultResponder: { kind: "mentions" } },
    })).body.group;
    expect((await api("POST", `/api/groups/${room.id}/messages`, { text: "hello", mode: "forever" })).status).toBe(400);
    const body = { text: "quiet note", mode: "chat", sendId: "mode_send_1234567890" };
    expect((await api("POST", `/api/groups/${room.id}/messages`, body)).status).toBe(202);
    expect((await api("POST", `/api/groups/${room.id}/messages`, { ...body, mode: "goal" })).status).toBe(409);

    const dm = (await api("GET", "/api/bots?messages=0")).body.groups.find((group: { dm?: boolean }) => group.dm);
    if (dm) expect((await api("POST", `/api/groups/${dm.id}/messages`, { text: "goal", mode: "goal" })).status).toBe(400);
  });

  it("automatically dispatches channel messages queued during a running turn", async () => {
    const bot = (await api("POST", "/api/bots", {
      name: "Queue worker",
      modelSelection: { instanceId: "slow", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    })).body.bot;
    const room = (await api("POST", "/api/groups", {
      name: "Queue checks",
      memberIds: [bot.id],
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } },
    })).body.group;
    const firstSendId = "channel_queue_first_1234";
    const secondSendId = "channel_queue_second_123";

    const first = await api("POST", `/api/groups/${room.id}/messages`, {
      text: "first request",
      sendId: firstSendId,
    });
    expect(first.status).toBe(202);
    expect(first.body.message).toMatchObject({ role: "user", text: "first request", sendId: firstSendId });

    await expect.poll(async () => {
      const state = (await api("GET", "/api/bots?messages=0")).body;
      return state.groups.find((candidate: { id: string }) => candidate.id === room.id)?.working;
    }).toBe(true);

    const queuedBody = { text: "second request", sendId: secondSendId };
    const queued = await api("POST", `/api/groups/${room.id}/messages`, queuedBody);
    expect(queued.status).toBe(202);
    expect(queued.body).toMatchObject({ queued: true, threadId: room.threadId });
    expect(queued.body.queueId).toEqual(expect.any(String));
    expect(queued.body.message).toBeUndefined();

    const retryWhileQueued = await api("POST", `/api/groups/${room.id}/messages`, queuedBody);
    expect(retryWhileQueued.body).toMatchObject({ queued: true, queueId: queued.body.queueId });
    writeFileSync(queueFinishGate, "observed the queued message and idempotent retry");

    await expect.poll(async () => {
      const state = (await api("GET", "/api/bots?messages=30")).body;
      const current = state.groups.find((candidate: { id: string }) => candidate.id === room.id);
      const userLines = current?.messages.filter((message: { role?: string }) => message.role === "user") ?? [];
      return {
        working: current?.working,
        sends: userLines.map((message: { sendId?: string }) => message.sendId),
      };
    }, { timeout: hostTimeout(10_000) }).toEqual({ working: false, sends: [firstSendId, secondSendId] });

    const state = (await api("GET", "/api/bots?messages=30")).body;
    const current = state.groups.find((candidate: { id: string }) => candidate.id === room.id);
    const firstUserAt = current.messages.findIndex((message: { sendId?: string }) => message.sendId === firstSendId);
    const secondUserAt = current.messages.findIndex((message: { sendId?: string }) => message.sendId === secondSendId);
    const firstReplyAt = current.messages.findIndex(
      (message: { role?: string }, index: number) => index > firstUserAt && message.role === "bot",
    );
    const secondReplyAt = current.messages.findIndex(
      (message: { role?: string }, index: number) => index > secondUserAt && message.role === "bot",
    );
    expect(firstUserAt).toBeGreaterThanOrEqual(0);
    expect(firstReplyAt).toBeGreaterThan(firstUserAt);
    expect(secondUserAt).toBeGreaterThan(firstReplyAt);
    expect(secondReplyAt).toBeGreaterThan(secondUserAt);
    expect(current.messages[secondUserAt]).toMatchObject({ queueId: queued.body.queueId });

    const retryAfterDrain = await api("POST", `/api/groups/${room.id}/messages`, queuedBody);
    expect(retryAfterDrain.body.message).toMatchObject({
      sendId: secondSendId,
      queueId: queued.body.queueId,
    });
  });
});
