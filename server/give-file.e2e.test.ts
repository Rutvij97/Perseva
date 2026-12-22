// End-to-end on the fakes: one scripted bot hands another a page it made, by the other's name; the copy lands in the
// receiving bot's own folder, which the receiving bot then shows and attaches from. No model is called.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
beforeAll(async () => {
  fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
}, 90_000);
afterAll(async () => { await fixture?.close(); });

it("gives a teammate a file of any type by name, where that teammate can open, show and attach it, and refuses what is not the giver's", async () => {
  const cli = (...args: string[]) => runControlOmb(args, { env: { PERSEVA_URL: fixture.info.url } }) as Promise<any>;
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  const turn = async (bot: any, steps: unknown[]) => {
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps, reply: "Done." } }));
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Go on.");
    expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
    return readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter((entry: any) => entry.botId === bot.id)
      .at(-1).evidence.filter((entry: any) => entry.step).map((entry: any) => entry.response.result.content[0].text as string);
  };
  const expert = (await cli("new-bot", "--name", "SEO Expert")).bot, chief = (await cli("new-bot", "--name", "Desk")).bot;
  const own = join(fixture.info.dataDir, "workspaces", expert.id);
  mkdirSync(own, { recursive: true });
  writeFileSync(join(own, "audit.html"), "<!doctype html><h1>Audit</h1>");
  writeFileSync(join(own, "notes.md"), "# Notes\n");

  const [page, notes, missing, nobody, theirs] = await turn(expert, [
    { tool: "give_file", arguments: { bot_id: "Desk", path: "audit.html" } },
    { tool: "give_file", arguments: { bot_id: chief.id, path: join(own, "notes.md"), name: "seo notes.md" } },
    { tool: "give_file", arguments: { bot_id: "Desk", path: "nothing.html" }, expectError: true },
    { tool: "give_file", arguments: { bot_id: "Nobody", path: "audit.html" }, expectError: true },
    { tool: "give_file", arguments: { bot_id: "Desk", path: join(fixture.info.dataDir, "workspaces", chief.id, "MEMORY.md") }, expectError: true },
  ]);
  const received = join(fixture.info.dataDir, "workspaces", chief.id, "received", "SEO Expert");
  expect(page).toBe(`Desk now has audit.html (29 bytes) at ${join(received, "audit.html")}. Give them that exact path in what you send them.`);
  expect(notes).toContain(join(received, "seo notes.md"));
  expect(readFileSync(join(received, "audit.html"), "utf8")).toBe("<!doctype html><h1>Audit</h1>");
  expect(missing).toMatch(/^No file was found at nothing\.html/);
  expect(nobody).toMatch(/^No bot with id or name "Nobody"/);
  expect(theirs).toMatch(/working folder|outside/i);
  expect(existsSync(join(fixture.info.dataDir, "workspaces", expert.id, "received"))).toBe(false);

  const [shown, attached, refused] = await turn(chief, [
    { tool: "show_html", arguments: { path: join(received, "audit.html"), title: "SEO audit" } },
    { tool: "attach_file", arguments: { path: join(received, "seo notes.md") } },
    { tool: "attach_file", arguments: { path: join(received, "audit.html") }, expectError: true },
  ]);
  expect(shown).toMatch(/^Shown as app [\w-]+\./);
  expect(attached).toMatch(/^Attached seo notes\.md \(8 bytes\)/);
  expect(refused).toContain("Show a web page in the chat with show_html");
}, 120_000);
