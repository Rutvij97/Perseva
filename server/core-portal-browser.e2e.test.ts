// Copyright (c) 2026 the Perseva authors.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-omb.ts";
import en from "../src/locales/en.json" with { type: "json" };
import { findChrome, launchPipeChrome, type ChromePage } from "./testing/chrome-pipe.ts";

const chrome = findChrome();
const word = (key: string, params: Record<string, string> = {}) => (en as Record<string, string>)[`server.portal.${key}`]!.replace(/\{(\w+)\}/g, (_m, name: string) => params[name] ?? "");
const HOSTILE_REPLY = 'Here it is. <img src=x onerror="window.__fromReply = 1"> <script>window.__fromReplyScript = 1</script> <b>bold</b>\n\n- **March** is [here](https://example.com/march)\n- not [here](javascript:window.__fromLink=1)';

/** The client's page in a real browser, where its security policy is the browser's to enforce, not ours to imitate. */
describe.skipIf(!chrome)("the client's page in a real browser", () => {
  it("signs in from the link, keeps the session out of every script's reach, refuses what its policy forbids, and chats", async () => {
    const state = join(mkdtempSync(join(tmpdir(), "perseva-portal-browser-")), "replies");
    const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_REPLIES: JSON.stringify([HOSTILE_REPLY]), FAKE_CLAUDE_REPLY_STATE: state });
    const { url } = fixture.info;
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return await response.json() as any;
    };
    const browser = await launchPipeChrome(chrome!, []);
    try {
      const { bot } = await api("POST", "/api/bots", { name: "Sprout" });
      await api("PATCH", "/api/config", { core: { clientEngines: "any" } });
      const made = await api("POST", "/api/clients/invitations", { botId: bot.id, email: "ana@client.test", choice: "chat", roomTitle: "March report" });
      const portal = made.link.split("#")[0] as string;

      const page: ChromePage = await browser.page();
      const text = () => page.evaluate<string>(`document.getElementById("app") ? document.getElementById("app").textContent : ""`);
      const until = (needle: string) => expect.poll(text, { timeout: 30_000, interval: 200 }).toContain(needle);

      expect((await page.navigate(made.link)).errorText).toBeUndefined();
      await until(word("empty"));
      expect(await text()).toContain("March report");
      expect(await text()).toContain(word("signedInAs", { email: "ana@client.test" }));

      // The token is out of the address, and the session is where no script can read it.
      expect(await page.evaluate(`location.href`)).toBe(portal);
      expect(await page.evaluate(`document.cookie`)).toBe("");
      expect(await page.evaluate(`localStorage.length + sessionStorage.length`)).toBe(0);

      await page.evaluate(`(() => { window.__refused = []; document.addEventListener("securitypolicyviolation", (event) => window.__refused.push(event.effectiveDirective)); return true; })()`);
      // What the page's policy forbids, the browser refuses: a script that is not the page's own, an inline handler,
      // text made into code, and a request to any other address, the app's own port among them.
      expect(await page.evaluate(`(() => { const s = document.createElement("script"); s.textContent = "window.__injected = 1"; document.head.appendChild(s); return window.__injected === undefined; })()`)).toBe(true);
      expect(await page.evaluate(`(() => { const d = document.createElement("div"); d.setAttribute("onclick", "window.__handler = 1"); document.body.appendChild(d); d.click(); d.remove(); return window.__handler === undefined; })()`)).toBe(true);
      // Asked from a timer, not from this probe itself: the browser's own inspector is allowed what a page is not.
      expect(await page.evaluate(`new Promise((resolve) => setTimeout(() => { try { resolve(String((0, eval)("1 + 1"))); } catch (error) { resolve("refused"); } }, 0))`)).toBe("refused");
      expect(await page.evaluate(`new Promise((resolve) => setTimeout(() => { try { resolve(String(new Function("return 2")())); } catch (error) { resolve("refused"); } }, 0))`)).toBe("refused");
      // Asked the way that needs no leave from the other side, so only this page's own policy can be what refuses it.
      expect(await page.evaluate(`fetch(${JSON.stringify(`${url}/api/health`)}, { mode: "no-cors" }).then(() => "reached", () => "refused")`)).toBe("refused");
      expect(await page.evaluate(`(() => { const i = document.createElement("img"); return new Promise((resolve) => { i.onerror = () => resolve("refused"); i.onload = () => resolve("loaded"); i.src = ${JSON.stringify(`${url}/favicon.svg`)}; setTimeout(() => resolve("refused"), 3000); }); })()`)).toBe("refused");
      // And the browser names its own policy as the reason for each, which rules out their having failed some other way.
      expect(await page.evaluate<string[]>(`[...new Set(window.__refused)].sort()`)).toEqual(["connect-src", "img-src", "script-src", "script-src-attr", "script-src-elem"]);

      // A message goes out on the cookie alone, and the answer is shown as text however it is written.
      await page.evaluate(`(() => { document.querySelector("textarea").value = "Can I get the March report?"; [...document.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(word("send"))}).click(); return true; })()`);
      await until("Here it is. <img src=x");
      expect(await text()).toContain("Can I get the March report?");
      expect(await page.evaluate(`document.querySelectorAll("#app img, #app script, #app b").length`)).toBe(0);
      expect(await page.evaluate(`[window.__fromReply, window.__fromReplyScript].every((value) => value === undefined)`)).toBe(true);
      // Its formatting is drawn, under the page's own policy, and a link is made only of an address on the web.
      expect(await page.evaluate(`document.querySelector("#app .rich ul li strong").textContent`)).toBe("March");
      expect(await page.evaluate(`[...document.querySelectorAll("#app a")].map((a) => a.getAttribute("href") + " " + a.rel + " " + a.target)`)).toEqual(["https://example.com/march noopener noreferrer _blank"]);
      expect(await page.evaluate(`window.__fromLink`)).toBeUndefined();

      // Coming back without the link is still signed in: the browser kept the session, not the page.
      expect((await page.navigate(portal)).errorText).toBeUndefined();
      await until("Here it is. <img src=x");

      // The link from the e-mail, opened again in the tab that is signed in: only what follows the # changes, the link
      // is used up, and the person stays where they were, still signed in.
      expect((await page.navigate(made.link)).errorText).toBeUndefined();
      await expect.poll(() => page.evaluate<string>(`location.href`), { timeout: 10_000, interval: 100 }).toBe(portal);
      await until("Here it is. <img src=x");
      expect((await page.navigate(`${portal}?again=1`)).errorText).toBeUndefined();
      await until("Here it is. <img src=x");

      // Signing out ends it, here and on the next visit.
      await page.evaluate(`(() => { [...document.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(word("signOut"))}).click(); return true; })()`);
      await until(word("signedOut"));
      expect((await page.navigate(portal)).errorText).toBeUndefined();
      await until(word("signedOut"));
      expect(await text()).not.toContain("March report");

      // A used link, opened again, says so and shows nothing.
      expect((await page.navigate(made.link)).errorText).toBeUndefined();
      await until(word("linkInvalid"));
    } finally {
      await browser.close();
      await fixture.close();
    }
  }, 240_000);
});
