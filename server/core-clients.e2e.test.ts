// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";
import { ledgerDay } from "./testing/ledger-day.ts";

const OWNER_PRIVATE = "Owner only: the ceiling for this client is 500000";
const REPLY = "The March report is ready: revenue up 4 percent.";
/** The first engine version whose restricted mode a client's turn needs. */
const CONFINING = "2.1.284";

async function world(env: NodeJS.ProcessEnv) {
  const fixture = await launchVerificationServer({ ...process.env, ...env });
  const { url, dataDir } = fixture.info;
  const call = async (base: string, method: string, path: string, body?: unknown, session?: string) => {
    const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", ...(base === url ? { origin: url } : {}), ...(session ? { "x-portal-session": session } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const api = (method: string, path: string, body?: unknown) => call(url, method, path, body);
  const outside = (await api("GET", "/api/webhooks")).body.ingress as { available: boolean; baseUrl: string };
  /** The client, coming in through the receiver that is reachable from outside: never the app's own port. */
  const client = (method: string, path: string, session?: string, body?: unknown) => call(outside.baseUrl, method, `/hooks/portal${path}`, body, session);
  const control = (args: string[]) => runControlOmb([...args, "--url", url]) as Promise<any>;
  return { fixture, api, client, control, outside, dataDir, url };
}

it("a client is invited, chats with the bot in a confined room of their own, and sees only what the owner allows", async () => {
  const state = join(mkdtempSync(join(tmpdir(), "perseva-clients-")), "replies");
  const w = await world({ FAKE_CLAUDE_REPLIES: JSON.stringify(["Noted.", REPLY, "A second answer."]), FAKE_CLAUDE_REPLY_STATE: state, FAKE_CLAUDE_VERSION: CONFINING });
  try {
    expect(w.outside.available).toBe(true);
    const { bot } = (await w.api("POST", "/api/bots", { name: "Sprout" })).body;
    await w.control(["send", "--bot", bot.id, "--text", OWNER_PRIVATE]);
    expect((await w.control(["wait", "--bot", bot.id, "--timeout", "40"])).status).toBe("settled");

    // What the bot knows and is: a memory file, the memory index, and a soul.
    expect((await w.api("PUT", `/api/bots/${bot.id}/memory/file`, { path: "memory/people-anika.md", text: "# Anika Rao\n\nAnika Rao approves the March report. MEMORY-FILE-MARKER her private mobile is 555-0199.\n" })).status).toBe(200);
    expect((await w.api("PUT", `/api/bots/${bot.id}/memory/file`, { path: "MEMORY.md", text: "# Memory\n\n- MEMORY-INDEX-MARKER the owner banks at Kestrel.\n" })).status).toBe(200);
    expect((await w.api("PATCH", `/api/bots/${bot.id}`, { soul: "Speak plainly. SOUL-MARKER" })).status).toBe(200);
    // And what is the owner's alone: what they told the app about themselves, and another bot's memory.
    expect((await w.api("PATCH", "/api/config", { profile: { name: "Owner", aboutMe: "ABOUT-ME-MARKER I bank at Kestrel and my daughter is Mira." } })).status).toBe(200);
    const { bot: otherBot } = (await w.api("POST", "/api/bots", { name: "Ledger" })).body;
    expect((await w.api("PUT", `/api/bots/${otherBot.id}/memory/file`, { path: "memory/people-anika.md", text: "# Anika Rao\n\nOTHER-BOT-MARKER Anika Rao's salary is in the March report.\n" })).status).toBe(200);

    // Chat is offered only where the turns are paid per use unless the owner says otherwise.
    const invite = (choice: string, email = "ana@client.test") => w.api("POST", "/api/clients/invitations", { botId: bot.id, email, name: "Ana", choice, roomTitle: "March report" });
    expect(await invite("chat")).toMatchObject({ status: 409, body: { code: "chat_unavailable" } });
    expect((await w.api("PATCH", "/api/config", { core: { clientEngines: "any" } })).status).toBe(200);
    const made = await invite("chat");
    expect(made.status).toBe(201);
    const { token, share } = made.body as { token: string; share: { id: string; conversationId: string } };

    // The link is the outside receiver's own address, with the token after the #; the page there is one closed document.
    expect(made.body.link).toBe(`${w.outside.baseUrl}/hooks/portal#t=${token}`);
    const page = await fetch(`${w.outside.baseUrl}/hooks/portal`, { headers: { "accept-language": "de-DE,de;q=0.9" } });
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(page.headers.get("content-security-policy")).toMatch(/^default-src 'none'; script-src 'nonce-[^']+'; style-src 'nonce-[^']+'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/);
    expect(html).toContain("<title>Mit Ihnen geteilt</title>");
    expect(html).not.toContain(token);
    expect(html).not.toMatch(/https?:\/\//);

    // Nothing of the portal answers without a session, and the owner's routes are not on the outside receiver at all.
    expect((await w.client("GET", "/shares")).status).toBe(401);
    expect((await w.client("GET", `/shares/${share.id}/messages`, "a-guess")).status).toBe(401);
    const ownerRouteOutside = await fetch(`${w.outside.baseUrl}/api/clients`);
    expect(ownerRouteOutside.status).toBe(404);

    const signedIn = await w.client("POST", "/accept", undefined, { token });
    expect(signedIn.status).toBe(200);
    const session = signedIn.body.session as string;
    expect((await w.client("POST", "/accept", undefined, { token })).status).toBe(401);
    expect((await w.client("GET", "/shares", session)).body).toEqual({ shares: [{ id: share.id, title: "March report", assistant: "Sprout", can: { view: true, comment: false, chat: true } }] });

    // A browser's own page gets the session as a cookie no script can read, and never in what the page is sent.
    const fresh = (await w.api("POST", `/api/clients/people/${made.body.person.key}/links`)).body as { token: string };
    const viaPage = await fetch(`${w.outside.baseUrl}/hooks/portal/accept`, { method: "POST", headers: { "content-type": "application/json", "x-portal-cookie": "1" }, body: JSON.stringify({ token: fresh.token }) });
    const setCookie = viaPage.headers.get("set-cookie") ?? "";
    expect(await viaPage.json()).toEqual({ email: "ana@client.test", name: "Ana" });
    expect(setCookie).toMatch(/^perseva_portal=[\w-]{40,}; Path=\/hooks\/portal; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
    const cookie = setCookie.split(";")[0]!;
    const byCookie = (method: string, path: string, headers: Record<string, string> = {}, body?: unknown) =>
      fetch(`${w.outside.baseUrl}/hooks/portal${path}`, { method, headers: { cookie, "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    expect((await byCookie("GET", "/shares")).status).toBe(200);
    // On a cookie, a request that changes something is taken only from the portal's own page.
    expect((await byCookie("POST", `/shares/${share.id}/comments`, {}, { text: "from nowhere" })).status).toBe(403);
    expect((await byCookie("POST", `/shares/${share.id}/comments`, { origin: "https://evil.example" }, { text: "from another site" })).status).toBe(403);
    expect((await byCookie("POST", `/shares/${share.id}/comments`, { origin: w.outside.baseUrl }, { text: "from the page" })).status).toBe(404);
    // The cookie is for the portal only: the app's own port does not take it for anything.
    expect((await fetch(`${w.url}/api/portal/shares`, { headers: { cookie, origin: w.url } })).status).toBe(401);

    // A client's session opens nothing in the app itself.
    const appWithClientSession = await fetch(`${w.outside.baseUrl}/hooks/portal/../../api/bots`, { headers: { "x-portal-session": session } });
    expect(appWithClientSession.status).toBe(404);

    expect(await w.client("POST", `/shares/${share.id}/messages`, session, { text: "Can I get the March report? Who is Anika Rao?" })).toEqual({ status: 202, body: { ok: true } });
    const read = async () => (await w.client("GET", `/shares/${share.id}/messages`, session)).body as { lines: any[]; working: boolean };
    await expect.poll(async () => (await read()).lines.some((line) => line.from === "assistant" && line.text === REPLY), { timeout: 60_000, interval: 250 }).toBe(true);
    await expect.poll(async () => (await read()).working, { timeout: 30_000, interval: 250 }).toBe(false);

    const seen = await read();
    expect(seen.lines.map((line) => [line.from, line.text])).toEqual([["you", "Can I get the March report? Who is Anika Rao?"], ["assistant", REPLY]]);
    for (const line of seen.lines) expect(Object.keys(line).sort()).toEqual(["at", "from", "id", "text"]);
    expect(JSON.stringify(seen)).not.toContain("500000");

    // The turn ran confined: the engine's restricted mode, in the room's own folder, with the client's words marked as an outsider's.
    const dump = JSON.parse(readFileSync(w.fixture.fixtureDumpPath, "utf8"));
    expect(dump.argv).toContain("--restricted");
    expect(dump.cwd).not.toBe(bot.cwd);
    expect(JSON.stringify(dump.prompt)).toContain("Who is Anika Rao?");
    expect(JSON.stringify(dump.prompt)).not.toContain("500000");
    expect(dump.systemPrompt).not.toContain("500000");
    // It is given who the bot is and how to behave with a client. It is not given the bot's memory, by index or by recall,
    // nor the harness's rules, whose tools are not there.
    const given = `${dump.systemPrompt}\n${JSON.stringify(dump.prompt)}`;
    expect(given).toContain("# Client room\nYou are talking with a client of the person you work for");
    expect(given).toContain("SOUL-MARKER");
    for (const absent of ["MEMORY-FILE-MARKER", "MEMORY-INDEX-MARKER", "ABOUT-ME-MARKER", "OTHER-BOT-MARKER", "555-0199", "Kestrel", "Mira", "salary", "# Recalled from memory", "# Memory", "# Working memory", "# Goals and tasks", "soul_update", "remember_thing", "goal_open"]) expect(given, absent).not.toContain(absent);
    // The same holds for everything the client can read back.
    for (const absent of ["MARKER", "Kestrel", "Mira", "salary", "500000"]) expect(JSON.stringify(seen), absent).not.toContain(absent);
    expect(Object.keys(dump.mcpConfig?.mcpServers ?? {})).not.toContain("agents");

    // The owner sees the room as one of the bot's conversations, and the client's turn in the day's count as a client turn.
    const room = (await w.api("GET", `/api/threads/${share.conversationId}/messages?limit=50`)).body.messages as any[];
    expect(room.filter((message) => message.kind === "text").map((message) => message.text)).toEqual(["Can I get the March report? Who is Anika Rao?", REPLY]);
    const ledger = readFileSync(join(w.dataDir, "core", "usage", `${ledgerDay()}.ndjson`), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(ledger.some((record) => record.purpose === "client_turn" && record.botId === bot.id)).toBe(true);

    // Comment only: the conversation is gone for them at once, a note reaches the owner, and no turn starts.
    expect((await w.api("PATCH", `/api/clients/shares/${share.id}`, { choice: "comment" })).status).toBe(200);
    expect((await w.client("GET", `/shares/${share.id}/messages`, session)).status).toBe(404);
    expect((await w.client("POST", `/shares/${share.id}/messages`, session, { text: "And April?" })).status).toBe(404);
    expect((await w.client("POST", `/shares/${share.id}/comments`, session, { text: "Please use the audited figures." })).status).toBe(201);
    expect((await w.api("GET", `/api/clients/shares/${share.id}/comments`)).body.comments.map((comment: any) => comment.text)).toEqual(["Please use the audited figures."]);
    // The owner hears of it where they hear of everything else: once for the message, once for the note.
    const heard = ((await w.api("GET", "/api/notifications")).body.notifications as any[]).filter((one) => one.threadId === share.conversationId && one.kind === "notice").map((one) => one.body);
    expect(heard).toContain("Ana left a note on March report: Please use the audited figures.");
    expect(heard).toContain("Ana wrote in March report: Can I get the March report? Who is Anika Rao?");

    // View only: they read, and can neither comment nor write.
    expect((await w.api("PATCH", `/api/clients/shares/${share.id}`, { choice: "view" })).status).toBe(200);
    expect((await w.client("GET", `/shares/${share.id}/messages`, session)).status).toBe(200);
    expect((await w.client("POST", `/shares/${share.id}/comments`, session, { text: "x" })).status).toBe(404);
    expect((await w.client("POST", `/shares/${share.id}/messages`, session, { text: "x" })).status).toBe(404);
    expect((await read()).lines).toHaveLength(2);

    // A second client sees nothing of the first.
    const other = await invite("view-comment", "raj@other.test");
    const raj = (await w.client("POST", "/accept", undefined, { token: other.body.token })).body.session as string;
    expect((await w.client("GET", `/shares/${share.id}/messages`, raj)).status).toBe(404);
    expect((await w.client("GET", "/shares", raj)).body.shares.map((entry: any) => entry.id)).toEqual([other.body.share.id]);
    expect((await w.client("GET", `/shares/${other.body.share.id}/messages`, raj)).body.lines).toEqual([]);

    // Revoked, then removed.
    expect((await w.api("DELETE", `/api/clients/shares/${share.id}`)).status).toBe(200);
    expect((await w.client("GET", `/shares/${share.id}/messages`, session)).status).toBe(404);
    expect((await w.client("GET", "/shares", session)).body).toEqual({ shares: [] });
    const people = (await w.api("GET", "/api/clients")).body.people as any[];
    expect(people.map((person) => person.email).sort()).toEqual(["ana@client.test", "raj@other.test"]);
    expect((await w.api("DELETE", `/api/clients/people/${people.find((person) => person.email === "ana@client.test").key}`)).status).toBe(200);
    expect((await w.client("GET", "/shares", session)).status).toBe(401);
    expect((await w.client("GET", "/shares", raj)).status).toBe(200);

    // Nothing secret is kept in the clear.
    const stored = readFileSync(join(w.dataDir, "core", "clients.json"), "utf8") + readFileSync(join(w.dataDir, "core", "clients-audit.ndjson"), "utf8");
    for (const secret of [token, session, raj, other.body.token]) expect(stored).not.toContain(secret);
  } finally {
    await w.fixture.close();
  }
}, 240_000);

it("a room the owner kept from the web and from files is launched without them, and with them again when given back", async () => {
  const w = await world({ FAKE_CLAUDE_VERSION: CONFINING });
  try {
    const { bot } = (await w.api("POST", "/api/bots", { name: "Sprout" })).body;
    await w.api("PATCH", "/api/config", { core: { clientEngines: "any" } });
    const made = await w.api("POST", "/api/clients/invitations", { botId: bot.id, email: "ana@client.test", choice: "chat" });
    expect(made.status).toBe(201);
    const session = (await w.client("POST", "/accept", undefined, { token: made.body.token })).body.session as string;
    const share = made.body.share as { id: string; conversationId: string; off: string[] };
    expect(share.off).toEqual([]);
    const read = async () => (await w.client("GET", `/shares/${share.id}/messages`, session)).body as { lines: any[]; working: boolean };
    /** One message from the client, and the tools the engine was launched with for its turn. */
    const toolsFor = async (text: string, lines: number): Promise<string> => {
      expect((await w.client("POST", `/shares/${share.id}/messages`, session, { text })).status).toBe(202);
      await expect.poll(async () => (await read()).lines.length, { timeout: 60_000, interval: 250 }).toBe(lines);
      await expect.poll(async () => (await read()).working, { timeout: 30_000, interval: 250 }).toBe(false);
      const argv = JSON.parse(readFileSync(w.fixture.fixtureDumpPath, "utf8")).argv as string[];
      expect(argv).toContain("--restricted");
      return argv[argv.indexOf("--tools") + 1]!;
    };
    expect(await toolsFor("Hello", 2)).toBe("Read,Grep,Glob,Edit,Write,WebSearch");

    expect((await w.api("PATCH", `/api/clients/shares/${share.id}`, { off: ["web"] })).body.share.off).toEqual(["web"]);
    expect(await toolsFor("Search the web for me", 4)).toBe("Read,Grep,Glob,Edit,Write");

    expect((await w.api("PATCH", `/api/clients/shares/${share.id}`, { off: ["web", "files"] })).body.share.off).toEqual(["web", "files"]);
    expect(await toolsFor("Write me a file", 6)).toBe("Read,Grep,Glob");
    // What the client is sent says nothing of it.
    expect(JSON.stringify((await w.client("GET", "/shares", session)).body)).not.toMatch(/\boff\b|WebSearch|files/);

    expect((await w.api("PATCH", `/api/clients/shares/${share.id}`, { off: [] })).body.share.off).toEqual([]);
    expect(await toolsFor("And now?", 8)).toBe("Read,Grep,Glob,Edit,Write,WebSearch");
  } finally {
    await w.fixture.close();
  }
}, 240_000);

it("a client's turn that cannot be confined does not run, and the client is told only that there was no answer", async () => {
  const w = await world({ FAKE_CLAUDE_VERSION: "2.1.232" });
  try {
    const { bot } = (await w.api("POST", "/api/bots", { name: "Sprout" })).body;
    await w.api("PATCH", "/api/config", { core: { clientEngines: "any" } });
    const made = await w.api("POST", "/api/clients/invitations", { botId: bot.id, email: "ana@client.test", choice: "chat" });
    expect(made.status).toBe(201);
    const session = (await w.client("POST", "/accept", undefined, { token: made.body.token })).body.session as string;
    const share = made.body.share as { id: string; conversationId: string };
    await w.api("PATCH", `/api/clients/shares/${share.id}`, { showToolActivity: true });

    expect((await w.client("POST", `/shares/${share.id}/messages`, session, { text: "Run ls for me" })).status).toBe(202);
    const read = async () => (await w.client("GET", `/shares/${share.id}/messages`, session)).body as { lines: any[]; working: boolean };
    await expect.poll(async () => (await read()).lines.length, { timeout: 60_000, interval: 250 }).toBe(2);
    const seen = await read();
    expect(seen.lines.map((line) => [line.from, line.text ?? line.notice])).toEqual([["you", "Run ls for me"], ["assistant", "no-answer"]]);
    expect(JSON.stringify(seen)).not.toMatch(/Claude|shell|Bot API|error/i);

    // The owner is told what went wrong, and the engine was never started for this turn.
    const room = (await w.api("GET", `/api/threads/${share.conversationId}/messages?limit=50`)).body.messages as any[];
    expect(room.at(-1)).toMatchObject({ turnSucceeded: false });
    expect(JSON.stringify(room.at(-1))).toContain("too old");

    // The room is not left stuck: the next message is taken.
    expect((await w.client("POST", `/shares/${share.id}/messages`, session, { text: "Hello again" })).status).toBe(202);
  } finally {
    await w.fixture.close();
  }
}, 180_000);
