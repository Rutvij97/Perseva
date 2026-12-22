// Copyright (c) 2026 the Perseva authors.
// A sealed demo workspace for the README's screenshots: the real server on the stand-in engine, with scripted replies.
//
//   mkdir -p <work dir> && cp scripts/demo-world.json <work dir>/script.json
//   node --experimental-strip-types scripts/demo-world.ts <work dir>
//
// Writes <work dir>/info.json ({ url, port, bots }) once staged and waits until <work dir>/stop exists. Then serve the
// page with `OMB_PORT=<port> OMB_UI_PORT=5199 pnpm exec vite` and capture it with the pinned test browser
// (`set viewport 1440 900 2`).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const { launchVerificationServer, runControlOmb } = await import(join(ROOT, "scripts", "control-omb.ts"));

const work = process.argv[2];
if (!work) throw new Error("name a work folder");
mkdirSync(work, { recursive: true });
const turns = join(work, "turns");
mkdirSync(turns, { recursive: true });

const agents = (name: string, input: Record<string, unknown>) => ({ name, server: "agents", input });
const script = JSON.parse(readFileSync(join(work, "script.json"), "utf8")) as {
  profile: string;
  bots: Array<{ key: string; name: string; title?: string; description?: string; section?: string }>;
  goal: { bot: string; ask: string; open: Record<string, unknown>; steps: Array<Record<string, unknown>>; finish: Record<string, unknown> };
  goalReplies: string[];
  chats: Array<{ bot: string; ask: string; reply: string }>;
  room?: { name: string; members: string[]; asks: Array<{ ask: string; reply: string }> };
  routines?: Array<{ bot: string; name: string; prompt: string; schedule: Record<string, unknown> }>;
  projects?: Array<{ name: string; emoji?: string; description?: string; instructions?: string; bots: Array<{ bot: string; note?: string }>; files?: Record<string, string>; chat?: { bot: string; title: string; ask: string; reply: string } }>;
};

// Turn N of the whole server plays turns/N.json; the goal's turns come first.
const goalTurns: unknown[][] = [
  [agents("goal_open", script.goal.open)],
  ...script.goal.steps.map((update) => [agents("goal_items", { update: [update] })]),
  [agents("goal_finish", script.goal.finish)],
];
goalTurns.forEach((calls, index) => writeFileSync(join(turns, `${index + 1}.json`), JSON.stringify(calls)));
const replyFile = join(work, "reply.md");

const fixture = await launchVerificationServer({
  ...process.env,
  FAKE_CLAUDE_TOOL_CALLS_DIR: turns,
  FAKE_CLAUDE_REPLY_FILE: replyFile,
  FAKE_CLAUDE_REPLIES: JSON.stringify(script.goalReplies),
  FAKE_CLAUDE_REPLY_STATE: join(work, "reply-index"),
  // With DEMO_STATIC_DIR (a built `dist`), the server serves the page itself and no dev server is needed.
}, undefined, undefined, undefined, undefined, undefined, [], undefined, process.env.DEMO_STATIC_DIR || undefined);
const { url, dataDir } = fixture.info;
const api = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: response.status, body: parsed };
};
const control = (args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const log: string[] = [];
const note = (line: string) => { log.push(line); writeFileSync(join(work, "log.txt"), log.join("\n") + "\n"); };

try {
  await api("PATCH", "/api/config", { onboarding: { completedAt: new Date().toISOString(), version: 99, reelSeen: true }, profile: { name: script.profile, email: "", aboutMe: "" } });
  const ids: Record<string, string> = {};
  const all = await api("GET", "/api/bots");
  const starter = (all.body?.bots ?? []).find((bot: any) => bot.name === "Fixture Starter");
  if (starter) await api("PATCH", `/api/bots/${starter.id}`, { name: "Perseva", title: "Chief of staff" });
  for (const bot of script.bots) {
    const made = await api("POST", "/api/bots", { name: bot.name, ...(bot.section ? { section: bot.section } : {}) });
    if (made.status >= 300) { note(`bot ${bot.name}: ${made.status} ${JSON.stringify(made.body).slice(0, 200)}`); continue; }
    ids[bot.key] = made.body.bot.id;
    const patch = await api("PATCH", `/api/bots/${made.body.bot.id}`, { ...(bot.title ? { title: bot.title } : {}), ...(bot.description ? { description: bot.description } : {}) });
    note(`bot ${bot.name}: ${made.body.bot.id} patch ${patch.status}`);
  }
  const goalBot = ids[script.goal.bot]!;
  await control(["send", "--bot", goalBot, "--text", script.goal.ask]);
  const goalsFile = join(dataDir, "core", "goals.json");
  for (let i = 0; i < 1800; i++) {
    await sleep(100);
    if (i % 15) continue;
    try {
      const goals = JSON.parse(readFileSync(goalsFile, "utf8")).goals as any[];
      if (goals.some((goal) => goal.status === "completed" || goal.outcome)) break;
    } catch {}
  }
  note(`goal: ${existsSync(goalsFile) ? readFileSync(goalsFile, "utf8").slice(0, 400) : "no file"}`);
  await sleep(3000);
  for (const chat of script.chats) {
    writeFileSync(replyFile, chat.reply);
    const sent = await control(["send", "--bot", ids[chat.bot]!, "--text", chat.ask]).catch((error: unknown) => String(error));
    note(`chat ${chat.bot}: ${JSON.stringify(sent).slice(0, 120)}`);
    await control(["wait", "--bot", ids[chat.bot]!, "--timeout", "60"]).catch(() => {});
    await sleep(1500);
  }
  if (script.room) {
    const room = await control(["new-channel", "--name", script.room.name, "--members", script.room.members.map((key) => ids[key]).join(",")]).catch((error: unknown) => ({ error: String(error) }));
    note(`room: ${JSON.stringify(room).slice(0, 300)}`);
    const channelId = room?.channel?.id ?? room?.id ?? room?.channelId;
    if (channelId) for (const { ask, reply } of script.room.asks) {
      writeFileSync(replyFile, reply);
      await control(["send-channel", "--channel", channelId, "--text", ask]).catch((error: unknown) => note(`room send: ${String(error)}`));
      await control(["wait", "--channel", channelId, "--timeout", "90"]).catch(() => {});
      await sleep(2000);
    }
  }
  for (const routine of script.routines ?? []) {
    const made = await api("POST", "/api/routines", { name: routine.name, prompt: routine.prompt, botId: ids[routine.bot], schedule: routine.schedule });
    note(`routine ${routine.name}: ${made.status} ${made.status >= 300 ? JSON.stringify(made.body).slice(0, 200) : ""}`);
  }
  const projects: Record<string, { id: string; threadId?: string }> = {};
  for (const project of script.projects ?? []) {
    const made = await api("POST", "/api/work-projects", { name: project.name });
    const id = made.body?.project?.id as string | undefined;
    if (!id) { note(`project ${project.name}: ${made.status} ${JSON.stringify(made.body).slice(0, 200)}`); continue; }
    const patch = await api("PATCH", `/api/work-projects/${id}`, { ...(project.emoji ? { emoji: project.emoji } : {}), ...(project.description ? { description: project.description } : {}), ...(project.instructions ? { instructions: project.instructions } : {}) });
    for (const member of project.bots) await api("PUT", `/api/work-projects/${id}/bots/${ids[member.bot]}`, { note: member.note ?? "" });
    for (const [name, text] of Object.entries(project.files ?? {})) await fetch(`${url}/api/work-projects/${id}/files/${encodeURIComponent(name)}`, { method: "PUT", body: text, headers: { origin: url } });
    projects[project.name] = { id };
    if (project.chat) {
      const started = await api("POST", `/api/work-projects/${id}/conversations`, { botId: ids[project.chat.bot], title: project.chat.title });
      const threadId = started.body?.threadId as string | undefined;
      if (threadId) {
        projects[project.name]!.threadId = threadId;
        writeFileSync(replyFile, project.chat.reply);
        await control(["send", "--bot", ids[project.chat.bot]!, "--task", threadId, "--text", project.chat.ask]).catch((error: unknown) => note(`project send: ${String(error)}`));
        await control(["wait", "--bot", ids[project.chat.bot]!, "--task", threadId, "--timeout", "60"]).catch(() => {});
        await sleep(1500);
      }
    }
    note(`project ${project.name}: ${id} patch ${patch.status}`);
  }
  writeFileSync(join(work, "info.json"), JSON.stringify({ url, projects, port: Number(new URL(url).port), dataDir, bots: ids }, null, 2));
  note("staged");
  while (!existsSync(join(work, "stop"))) await sleep(1000);
} catch (error) {
  note(`failed: ${error instanceof Error ? error.stack : String(error)}`);
  writeFileSync(join(work, "info.json"), JSON.stringify({ error: String(error) }));
} finally {
  await fixture.close();
}
