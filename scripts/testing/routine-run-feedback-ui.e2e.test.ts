import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { runControlOmb } from "../control-omb.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";

let child: ChildProcess | undefined;
afterAll(() => waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }));

(process.env.OMB_UI_E2E === "1" ? it : it.skip)("Run now shows pending, its exact result, and retryable request errors", async () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  let output = "";
  child = spawn(process.execPath, ["--experimental-strip-types", "scripts/control-omb.ts", "ui", "launch"], { cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout!.on("data", chunk => { output += chunk; });
  let fixture: { ui: string; url: string; botId: string };
  await expect.poll(() => {
    try { fixture = JSON.parse(output); return Boolean(fixture.ui); } catch { return false; }
  }, { timeout: 120_000 }).toBe(true);
  const ui = (verb: string, ...args: string[]) => runControlOmb(["ui", verb, "--ui", fixture.ui, ...args]) as Promise<any>;
  const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
  const click = (name: string) => ui("click", "--name", name);
  const response = await fetch(`${fixture!.url}/api/routines`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Feedback fixture", prompt: "Reply with the fixture response.", botId: fixture!.botId, enabled: true, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 1_800_000 } }) });
  expect(response.ok).toBe(true);
  const { routine } = await response.json();
  // A routine's panel (Run now, its recent runs) opens from its card on the week. Only a routine that is on has a
  // card there; its first run of its own is half an hour away, long after this test.
  await click("Calendar");
  const card = `document.querySelector('[data-event-card][aria-label^="Feedback fixture"]')`;
  await expect.poll(() => evaluate(`Boolean(${card})`), { timeout: 15_000 }).toBe(true);
  await evaluate(`${card}.click()`);
  const panel = () => evaluate('document.querySelector(\'aside[aria-label="Automation"]\')?.innerText ?? ""') as Promise<string>;
  const runButton = `[...document.querySelectorAll('aside[aria-label="Automation"] button')].find(b => /^(Run now|Starting…)$/.test(b.textContent.trim()))`;
  const runs = async () => (await fetch(`${fixture!.url}/api/routines`).then(r => r.json())).runs.filter((run: any) => run.routineId === routine.id);
  await expect.poll(panel).toContain("It hasn't run yet.");
  // Delay only this fixture's run POST; two queued clicks must still send once.
  await evaluate(`window.fixtureFetch = window.fetch; window.runPosts = 0; window.fetch = async (...args) => { if (String(args[0]).endsWith('/${routine.id}/run')) { window.runPosts++; await new Promise(resolve => window.releaseRun = resolve); } return window.fixtureFetch(...args); }; const button = ${runButton}; button.click(); button.click(); true`);
  await expect.poll(panel).toContain("Starting…");
  await expect.poll(() => evaluate('window.runPosts')).toBe(1);
  expect(await evaluate(`${runButton}.disabled`)).toBe(true);
  await evaluate('window.releaseRun(); true');
  await expect.poll(async () => (await runs()).map((run: any) => run.status), { timeout: 30_000 }).toEqual(["completed"]);
  // The panel lists the run it started and offers Run now again.
  await expect.poll(panel, { timeout: 15_000 }).not.toContain("It hasn't run yet.");
  await expect.poll(panel).toContain("Run now");
  expect(await panel()).toContain("✓");
  // A request that is turned away shows its error and no new run, and can be tried again.
  await evaluate(`window.fetch = (...args) => String(args[0]).endsWith('/${routine.id}/run') ? Promise.resolve(new Response(JSON.stringify({error:'Fixture run rejected'}), {status:409, headers:{'Content-Type':'application/json'}})) : window.fixtureFetch(...args); ${runButton}.click(); true`);
  await expect.poll(() => evaluate('document.querySelector(\'aside[aria-label="Automation"] [role=alert]\')?.textContent ?? ""')).toContain("Fixture run rejected");
  expect(await runs()).toHaveLength(1);
  await evaluate(`window.fetch = window.fixtureFetch; ${runButton}.click(); true`);
  await expect.poll(async () => (await runs()).map((run: any) => run.status), { timeout: 30_000 }).toEqual(["completed", "completed"]);
  await expect.poll(() => evaluate('document.querySelector(\'aside[aria-label="Automation"] [role=alert]\')?.textContent ?? ""')).toBe("");
  if (process.env.OMB_RUN_FEEDBACK_SCREENSHOT) await ui("screenshot", "--out", process.env.OMB_RUN_FEEDBACK_SCREENSHOT);
}, 180_000);
