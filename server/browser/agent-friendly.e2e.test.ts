// Copyright (c) 2026 the Perseva authors.
// The places where a model driving the browser lost calls, each found by giving a real model real jobs:
// a page read before it had drawn itself, a page that never finishes loading, a time
// field that showed its inner parts and took no value, a list that hid its options, and answers that did not say what
// had happened. On real Chrome, because each is about what Chrome itself does.
import { createServer, type AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hostTimeout } from "../testing/host-timeout.ts";
import { FixtureServer } from "./cdp/testing/fixtures.ts";
import { CHROME } from "./cdp/testing/real-chrome.ts";
import { STILL_LOADING } from "./dispatch.ts";
import { failureNote } from "./failure-kind.ts";
import type { BrowserTarget } from "./service.ts";
import { startService, type RealService } from "./testing/real-service.ts";

const suite = CHROME ? describe : describe.skip;

suite("the browser as a model needs it, on real Chrome", () => {
  let fx: FixtureServer;
  let real: RealService;
  let bots = 0;

  beforeAll(async () => {
    fx = await FixtureServer.start();
    real = await startService();
  }, hostTimeout(240_000));

  afterAll(async () => {
    await real?.close();
    await fx?.close();
  });

  const bot = (): BrowserTarget => ({ session: `friendly-${++bots}`, key: `temp:friendly-${bots}` });
  const page = (path: string, body: string) => fx.page(path, `<!doctype html><meta charset="utf-8"><title>${path.slice(1)}</title>${body}`);
  const call = async (target: BrowserTarget, name: string, args: Record<string, unknown> = {}) => {
    const result = await real.call(target, name, args);
    return { text: real.text(result), failed: result.isError === true };
  };
  const refOf = (snapshot: string, role: string, name: string) => new RegExp(`\\[${role} "${name}"[^\\n]*?\\]\\((e\\d+)\\)`).exec(snapshot)?.[1];
  const stories = Array.from({ length: 40 }, (_, index) => `<p><a href="/story-${index + 1}">Story number ${index + 1} of the day</a></p>`).join("");

  it("reads a page that draws itself after it has loaded once it has, in the answer to opening it", async () => {
    fx.route("/late-stories", { body: stories, type: "text/html", delayMs: 900 });
    const url = page("/late", `<div id="app">Loading</div><script>fetch("/late-stories").then((answer) => answer.text()).then((html) => { document.getElementById("app").innerHTML = html; });</script>`);
    const opened = await call(bot(), "agent_browser_open", { url });
    expect(opened.failed).toBe(false);
    expect(opened.text).toContain("Story number 1 of the day");
    expect(opened.text).toContain("Story number 40 of the day");
    expect(opened.text).not.toContain(STILL_LOADING);
  }, hostTimeout(90_000));

  it("reads a page with one request that never answers instead of failing when its time is up", async () => {
    fx.route("/never-answers.png", { body: "", type: "image/png", delayMs: 120_000 });
    const url = page("/held-open", `<h1>Everything is here</h1>${stories}<img src="/never-answers.png" alt="">`);
    const began = Date.now();
    const opened = await call(bot(), "agent_browser_open", { url });
    const took = Date.now() - began;
    expect(opened.failed).toBe(false);
    expect(opened.text).toContain("Everything is here");
    expect(opened.text).toContain("Story number 40 of the day");
    // Waiting for `load` would run out the call's fifteen seconds and answer with an error and no page.
    expect(took).toBeLessThan(hostTimeout(8_000));
  }, hostTimeout(90_000));

  it("says so when a page was still showing nothing at the end of the time allowed", async () => {
    fx.route("/never-data", { body: "late", type: "text/plain", delayMs: 120_000 });
    const url = page("/empty-shell", `<div id="app"></div><script>fetch("/never-data").then((answer) => answer.text()).then((text) => { document.getElementById("app").textContent = text; });</script>`);
    const opened = await call(bot(), "agent_browser_open", { url });
    expect(opened.failed).toBe(false);
    expect(opened.text).toContain(STILL_LOADING);
  }, hostTimeout(90_000));

  it("answers at once, with the dialog, when a page opens one while it loads", async () => {
    const target = bot();
    const url = page("/asks-first", `<p>before</p><script>alert("Read this first");</script><p>after</p>`);
    const began = Date.now();
    const opened = await call(target, "agent_browser_open", { url });
    expect(Date.now() - began).toBeLessThan(hostTimeout(4_000));
    expect(opened.text).toContain("Read this first");
    expect((await call(target, "agent_browser_dialog", { accept: true })).failed).toBe(false);
    expect((await call(target, "agent_browser_snapshot")).text).toContain("after");
  }, hostTimeout(90_000));

  it("answers a click that went to a page which draws itself late with that page drawn", async () => {
    fx.route("/late-stories-2", { body: stories, type: "text/html", delayMs: 700 });
    page("/late-2", `<div id="app">Loading</div><script>fetch("/late-stories-2").then((answer) => answer.text()).then((html) => { document.getElementById("app").innerHTML = html; });</script>`);
    const target = bot();
    const opened = await call(target, "agent_browser_open", { url: page("/starts-here", `<a href="/late-2">to the stories</a>`) });
    const link = /\[to the stories\]\((e\d+)/.exec(opened.text)?.[1];
    expect(link).toBeTruthy();
    await call(target, "agent_browser_click", { ref: link });
    const after = await call(target, "agent_browser_snapshot");
    expect(after.text).toContain("Story number 40 of the day");
  }, hostTimeout(90_000));

  it("shows a date or time field as one field that says the form it takes, and fills it", async () => {
    const target = bot();
    const url = page("/when", `<form><label>Delivery time <input type="time" id="t"></label> <label>Day <input type="date" id="d"></label> <label>Starts <input type="datetime-local" id="s"></label> <label>Billing month <input type="month" id="m"></label></form>`);
    const opened = await call(target, "agent_browser_open", { url });
    expect(opened.text).toContain(`[time field "Delivery time" [empty, takes HH:MM]]`);
    expect(opened.text).toContain(`[date field "Day" [empty, takes YYYY-MM-DD]]`);
    expect(opened.text).toContain(`[date field "Starts" [empty, takes YYYY-MM-DDTHH:MM]]`);
    expect(opened.text).toContain(`[date field "Billing month" [empty, takes YYYY-MM]]`);
    // The hour, minute and picker parts Chrome draws inside such a field are not things to act on.
    expect(opened.text).not.toMatch(/spinbutton|Show time picker|Show date picker/);
    const time = refOf(opened.text, "time field", "Delivery time")!;
    const day = refOf(opened.text, "date field", "Day")!;
    expect(time && day).toBeTruthy();

    const refused = await call(target, "agent_browser_fill", { ref: time, text: "6:30 pm" });
    expect(refused.failed).toBe(true);
    expect(refused.text).toContain(`did not take "6:30 pm"`);
    expect(refused.text).toContain("HH:MM");

    expect((await call(target, "agent_browser_fill", { ref: time, text: "18:30" })).text).toContain("Filled the field.");
    expect((await call(target, "agent_browser_fill", { ref: day, text: "2026-11-13" })).text).toContain("Filled the field.");
    const after = await call(target, "agent_browser_snapshot");
    expect(after.text).toContain(`[time field "Delivery time" [value="18:30"] [takes HH:MM]]`);
    expect(after.text).toContain(`[date field "Day" [value="2026-11-13"] [takes YYYY-MM-DD]]`);
    expect((await call(target, "agent_browser_eval", { script: "document.querySelector('#t').value + ' ' + document.querySelector('#d').value" })).text).toContain("18:30 2026-11-13");
    // The older form of the snapshot names the field the same way.
    expect((await call(target, "agent_browser_snapshot", { tree: true })).text).toMatch(/- time field "Delivery time" \[ref=e\d+\] \[value="18:30"\] \[takes HH:MM\]/);
  }, hostTimeout(90_000));

  it("names a list's options beside it and says which one was chosen", async () => {
    const target = bot();
    const many = Array.from({ length: 20 }, (_, index) => `<option value="c${index + 1}">Country ${index + 1}</option>`).join("");
    const url = page("/lists", `<label>Size <select id="size"><option value="">Choose a size</option><option value="s">Small</option><option value="m">Medium</option></select></label> <label>Country <select>${many}</select></label>`);
    const opened = await call(target, "agent_browser_open", { url });
    expect(opened.text).toContain(`[combobox "Size" [value="Choose a size"] [options: "Choose a size", "Small", "Medium"]]`);
    expect(opened.text).toMatch(/\[combobox "Country" \[value="Country 1"\] \[options: "Country 1", .*"Country 12", and 8 more\]\]/);
    const size = refOf(opened.text, "combobox", "Size")!;
    const chosen = await call(target, "agent_browser_select", { ref: size, values: ["Medium"] });
    expect(chosen.failed).toBe(false);
    expect(chosen.text).toContain(`Selected "Medium"`);
    expect((await call(target, "agent_browser_eval", { script: "document.querySelector('#size').value" })).text).toContain(`"m"`);
    // Chosen by its value, it is still named as the page shows it.
    expect((await call(target, "agent_browser_select", { ref: size, values: ["s"] })).text).toContain(`Selected "Small"`);
  }, hostTimeout(90_000));

  it("ends a failure with what kind it is and what to do next", async () => {
    const target = bot();
    // A port nothing listens on: one that was free a moment ago.
    const free = await new Promise<number>((resolve) => { const probe = createServer(); probe.listen(0, "127.0.0.1", () => { const { port } = probe.address() as AddressInfo; probe.close(() => resolve(port)); }); });
    const refused = await call(target, "agent_browser_open", { url: `http://127.0.0.1:${free}/nothing-listens-here` });
    expect(refused.failed).toBe(true);
    expect(refused.text).toContain("ERR_CONNECTION_REFUSED");
    expect(refused.text).toContain(failureNote("transient"));
    // A port Chrome itself will not open is a refusal, not something to try again.
    expect((await call(target, "agent_browser_open", { url: "http://127.0.0.1:1/" })).text).toContain(failureNote("blocked"));

    for (const [status, kind] of [[404, "not_found"], [429, "quota"], [403, "blocked"], [503, "transient"]] as const) {
      const url = fx.route(`/answers-${status}`, { status, body: `<!doctype html><title>${status}</title><p>the site's own page for ${status}</p>` });
      const opened = await call(target, "agent_browser_open", { url });
      // The site's page is still shown: what it says is often the way round.
      expect(opened.failed, String(status)).toBe(false);
      expect(opened.text).toContain(`the site answered HTTP ${status}`);
      expect(opened.text).toContain(`the site's own page for ${status}`);
      expect(opened.text).toContain(failureNote(kind));
    }
    const fine = await call(target, "agent_browser_open", { url: page("/fine", "<p>all well</p>") });
    expect(fine.text).not.toContain("Failure kind:");
    // What the call itself got wrong has no kind: the message already says what to change.
    const stale = await call(target, "agent_browser_click", { ref: "e9999" });
    expect(stale.failed).toBe(true);
    expect(stale.text).not.toContain("Failure kind:");
  }, hostTimeout(90_000));

  it("does not run the same call a fourth time after it failed the same way three times running", async () => {
    const target = bot();
    await call(target, "agent_browser_open", { url: page("/counted", `<button onclick="window.pressed = (window.pressed || 0) + 1">Press</button>`) });
    const failures = [];
    for (let tries = 0; tries < 3; tries++) failures.push(await call(target, "agent_browser_click", { ref: "e9999" }));
    expect(failures.every((one) => one.failed && /stale/.test(one.text))).toBe(true);
    const fourth = await call(target, "agent_browser_click", { ref: "e9999" });
    expect(fourth.failed).toBe(true);
    expect(fourth.text).toContain("failed 3 times running");
    expect(fourth.text).toContain("was not run again");
    // Another call is not held back, and after it the first may be tried again.
    const snapshot = await call(target, "agent_browser_snapshot");
    expect(snapshot.failed).toBe(false);
    const again = await call(target, "agent_browser_click", { ref: "e9999" });
    expect(again.text).toMatch(/stale/);
    expect(again.text).not.toContain("was not run again");
    const press = /\[button "Press"\]\((e\d+)\)/.exec(snapshot.text)?.[1];
    expect((await call(target, "agent_browser_click", { ref: press })).failed).toBe(false);
  }, hostTimeout(90_000));

  it("says what it waited for and how long", async () => {
    const target = bot();
    const url = page("/soon", `<p id="out">working</p><script>setTimeout(() => { document.getElementById("out").textContent = "ready now"; }, 700);</script>`);
    await call(target, "agent_browser_open", { url });
    const waited = await call(target, "agent_browser_wait", { text: "ready now" });
    expect(waited.failed).toBe(false);
    expect(waited.text).toMatch(/^Waited \d+(\.\d)?s: the text "ready now" is on the page; /);
    expect((await call(target, "agent_browser_wait", { ms: 50 })).text).toMatch(/^Done waiting; /);
  }, hostTimeout(90_000));
});
