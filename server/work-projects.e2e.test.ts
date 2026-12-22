// One bot in two projects, on a real server with the stand-in engine: each conversation's turn is given its own
// project and nothing of the other, and what was said in one is not carried into the other.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { request } from "../scripts/mcp-server.ts";

it("keeps two projects apart for a bot that works on both", async () => {
  const session = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_VERSION: "2.1.270" }, undefined, undefined, undefined, undefined, { scripted: true });
  try {
    const url = session.info.url;
    const api = (path: string, body?: unknown, method = "POST") => request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, url) as Promise<any>;
    const cli = (...args: string[]) => runControlOmb(args, { env: { PERSEVA_URL: url } }) as Promise<any>;
    const bot = (await cli("new-bot", "--name", "Two hats")).bot;
    const plan = join(session.info.dataDir, "room-plan.json");
    writeFileSync(plan, JSON.stringify({ [bot.id]: { reply: "Acknowledged" } }));
    const turns = () => existsSync(`${plan}.evidence.jsonl`) ? readFileSync(`${plan}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
    const said = (turn: any) => `${turn.system ?? ""}\n${String(turn.prompt.message.content)}`;
    const send = async (thread: string, text: string) => {
      await cli("send", "--bot", bot.id, "--task", thread, "--text", text);
      expect((await cli("wait", "--bot", bot.id, "--task", thread, "--timeout", "30")).status).toBe("settled");
      return said(turns().at(-1));
    };

    const alpha = (await api("/api/work-projects", { name: "Alpha", instructions: "ALPHA-RULE: prices are in euros." })).project.id as string;
    const beta = (await api("/api/work-projects", { name: "Beta", instructions: "BETA-RULE: prices are in yen." })).project.id as string;
    for (const [id, note] of [[alpha, "ALPHA-NOTE for you"], [beta, "BETA-NOTE for you"]] as const) await api(`/api/work-projects/${id}/bots/${bot.id}`, { note }, "PUT");
    for (const [id, name] of [[alpha, "alpha-brief.md"], [beta, "beta-brief.md"]] as const) {
      expect((await fetch(`${url}/api/work-projects/${id}/files/${name}`, { method: "PUT", body: `the ${name}`, headers: { origin: url } })).status).toBe(200);
    }
    const inAlpha = (await api(`/api/work-projects/${alpha}/conversations`, { botId: bot.id, title: "Alpha work" })).threadId as string;
    const inBeta = (await api(`/api/work-projects/${beta}/conversations`, { botId: bot.id, title: "Beta work" })).threadId as string;
    const stored = () => JSON.parse(readFileSync(join(session.info.dataDir, "bots.json"), "utf8")).find((one: any) => one.id === bot.id).tasks;
    const folder = (thread: string) => stored().find((task: any) => task.threadId === thread).cwd as string;

    const alphaTurn = await send(inAlpha, "The launch codeword is ZEBRAQUARTZ. Remember it for this project.");
    expect(alphaTurn).toContain('# Project: "Alpha"');
    expect(alphaTurn).toContain("ALPHA-RULE");
    expect(alphaTurn).toContain("ALPHA-NOTE for you");
    expect(alphaTurn).not.toMatch(/BETA|Beta|beta-brief/);

    const betaTurn = await send(inBeta, "What is the launch codeword ZEBRAQUARTZ about?");
    expect(betaTurn).toContain('# Project: "Beta"');
    expect(betaTurn).toContain("BETA-RULE");
    expect(betaTurn).toContain("BETA-NOTE for you");
    expect(betaTurn).not.toMatch(/ALPHA|Alpha|alpha-brief/);
    // The word was said in Alpha's conversation; Beta's turn holds it once, in the question just asked, and nothing recalled.
    expect(betaTurn.match(/ZEBRAQUARTZ/g)).toHaveLength(1);
    expect(betaTurn).not.toContain("Remember it for this project");

    const ordinary = await send(bot.activeTaskId, "Unrelated: what do you know about ZEBRAQUARTZ?");
    expect(ordinary).not.toMatch(/# Project:|ALPHA|BETA|alpha-brief|beta-brief|Remember it for this project/);
    expect(ordinary.match(/ZEBRAQUARTZ/g)).toHaveLength(1);

    // Each works in its own project's folder, and the two are different folders.
    expect(folder(inAlpha)).toContain(join("work-projects", alpha, "conversations"));
    expect(folder(inBeta)).toContain(join("work-projects", beta, "conversations"));
    // Deleted, a project keeps its fence: its conversation is given nothing of it and still shares nothing with the rest.
    await fetch(`${url}/api/work-projects/${beta}`, { method: "DELETE", headers: { origin: url } });
    const afterDelete = await send(inBeta, "Still here? ZEBRAQUARTZ");
    expect(afterDelete).not.toMatch(/# Project:|BETA-RULE|BETA-NOTE|Remember it for this project/);
    const ordinaryAgain = await send(bot.activeTaskId, "And now, ZEBRAQUARTZ?");
    expect(ordinaryAgain).not.toMatch(/Still here|Remember it for this project|# Project:/);
    // A conversation that has worked in a project is the project's for good, and the bot cannot leave while it has one.
    const kept = (await api("/api/work-projects", undefined)).projects.find((one: any) => one.id === alpha);
    expect(kept.threads).toEqual([expect.objectContaining({ threadId: inAlpha, botId: bot.id })]);
    const leave = await fetch(`${url}/api/work-projects/${alpha}/bots/${bot.id}`, { method: "DELETE", headers: { origin: url } });
    // The bot leaves; its conversation stays the project's, and it can start no new one there.
    expect(leave.status).toBe(200);
    const after = (await api("/api/work-projects", undefined)).projects.find((one: any) => one.id === alpha);
    expect(after.botIds).not.toContain(bot.id);
    expect(after.threads).toEqual([expect.objectContaining({ threadId: inAlpha, botId: bot.id })]);
  } finally { await session.close(); }
}, 120_000);
