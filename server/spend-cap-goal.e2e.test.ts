// The isolated fake-engine fixture with a stand-in enterprise layer granting `budgets` and `billing`, and a scripted coordinator reply.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { launchVerificationServer, runControlOmb, type VerificationServer } from "../scripts/control-omb.ts";
import { removeTempDir } from "./testing/cleanup.ts";

describe("spend cap inside a team goal run", () => {
  let session: VerificationServer;
  let layerDir: string;

  beforeEach(async () => {
    layerDir = mkdtempSync(join(tmpdir(), "omb-fake-layer-goal-"));
    mkdirSync(join(layerDir, "server"));
    writeFileSync(join(layerDir, "server", "index.js"), 'export async function register() { return { customer: "Fixture Co", features: ["budgets", "billing"], expiresAt: "2099-01-01" }; }\n');
    session = await launchVerificationServer({
      ...process.env,
      // FAKE_CLAUDE_REPLY_STATE unset: every invocation replays index 0, so an accidental retry would price another turn.
      FAKE_CLAUDE_REPLIES: JSON.stringify([
        'The plan is ready.\n<perseva-goal>{"status":"continue","next":"Worker","instruction":"Do the thing","detail":"Plan ready"}</perseva-goal>',
      ]),
    }, undefined, undefined, undefined, { dir: layerDir, licenseKey: "fixture-key" });
  }, 60_000);

  afterEach(async () => {
    console.info(JSON.stringify(session.info));
    await session.close();
    await removeTempDir(layerDir);
  });

  const control = (args: string[]) => runControlOmb([...args, "--url", session.info.url]) as Promise<any>;
  const api = (path: string, init: RequestInit = {}) => fetch(`${session.info.url}${path}`, init);
  const put = (body: unknown) => api("/api/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("pauses a capped goal in a group chat on its card with the cap detail, without retrying the refusal", async () => {
    expect((await (await api("/api/edition")).json())).toMatchObject({ edition: "enterprise", features: ["billing", "budgets"] });

    // The fake engine reports $0.01 per turn: a $0.01 cap lets the lead's first turn finish, then refuses the goal's next step.
    expect((await put({
      budgets: { monthlyUsd: 0.01, warnAtPercent: 50 },
      billing: { currency: "USD", prices: { default: { inputPerMillion: 1000, outputPerMillion: 2000 } } },
    })).status).toBe(200);

    const lead = (await control(["new-bot", "--name", "Lead"])) as { bot: { id: string } };
    const worker = (await control(["new-bot", "--name", "Worker"])) as { bot: { id: string } };
    const roomRes = await api("/api/groups", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Capped goal room", memberIds: [lead.bot.id, worker.bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.bot.id } } }),
    });
    expect(roomRes.status).toBe(201);
    const room = (await roomRes.json()) as { group: { id: string; threadId: string } };

    const sent = await api(`/api/groups/${encodeURIComponent(room.group.id)}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "ship the plan", mode: "goal" }),
    });
    expect(sent.status).toBe(202);

    let card: any;
    await expect.poll(async () => {
      const page = (await (await api(`/api/threads/${encodeURIComponent(room.group.threadId)}/messages?limit=50`)).json()) as any;
      card = page.messages.find((m: any) => m.kind === "goal.run");
      return card?.goalRun.status;
    }, { timeout: 30_000 }).toBe("paused");
    expect(card.goalRun.detail).toContain("monthly spend limit");
    expect(card.goalRun).toMatchObject({ coordinatorBotId: lead.bot.id, list: { can: { resume: true, stop: true } } });

    const page = (await (await api(`/api/threads/${encodeURIComponent(room.group.threadId)}/messages?limit=50`)).json()) as any;
    expect(page.messages.some((m: any) => /retrying once/i.test(m.tool?.name ?? ""))).toBe(false);
    const usage = (await (await api("/api/usage")).json()) as any;
    expect(usage.budget).toMatchObject({ monthlyUsd: 0.01, exceeded: true });
    expect(usage.total.turns).toBe(1);
  }, 150_000);

  it("pauses a capped goal on its card with the cap detail, without retrying the refusal", async () => {
    expect((await put({
      budgets: { monthlyUsd: 0.01, warnAtPercent: 50 },
      billing: { currency: "USD", prices: { default: { inputPerMillion: 1000, outputPerMillion: 2000 } } },
    })).status).toBe(200);
    const { bot } = (await control(["new-bot", "--name", "Solo"])) as { bot: { id: string } };
    const threadId = ((await (await api("/api/bots?messages=0")).json()) as any).bots.find((b: any) => b.id === bot.id).threadId as string;

    const sent = await api(`/api/bots/${encodeURIComponent(bot.id)}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "finish the thing", mode: "goal", threadId: threadId }),
    });
    expect(sent.status).toBe(202);

    let card: any;
    await expect.poll(async () => {
      const page = (await (await api(`/api/threads/${encodeURIComponent(threadId)}/messages?limit=50`)).json()) as any;
      card = page.messages.find((m: any) => m.kind === "goal.run");
      return card?.goalRun.status;
    }, { timeout: 30_000 }).toBe("paused");
    // The goal waits on its card with the reason, for the person to resume once the limit is raised.
    expect(card.goalRun.detail).toContain("monthly spend limit");
    expect(card.goalRun).toMatchObject({ turnCount: 1, list: { can: { resume: true, stop: true } } });

    const page = (await (await api(`/api/threads/${encodeURIComponent(threadId)}/messages?limit=50`)).json()) as any;
    expect(page.messages.some((m: any) => /retrying once/i.test(m.tool?.name ?? ""))).toBe(false);

    const usage = (await (await api("/api/usage")).json()) as any;
    expect(usage.budget).toMatchObject({ monthlyUsd: 0.01, exceeded: true });
    expect(usage.total.turns).toBe(1);
  }, 150_000);
});
