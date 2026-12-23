// Copyright (c) 2026 the Perseva authors.
// The phone app's own screen: finds the server this phone is paired with and opens it, or pairs with one.
import { readPairingLink, readTyped, serverLabel } from "./pairing.js";
import { nativeShell } from "./native.js";

const shell = nativeShell();
const sections = ["connecting", "welcome", "typed", "trouble"];
const el = (id) => document.getElementById(id);
const show = (id) => { for (const one of sections) el(one).hidden = one !== id; };
const say = (id, text) => { const node = el(id); node.textContent = text; node.hidden = !text; };

const PROBLEMS = {
  "empty": "Nothing was scanned.",
  "not-a-link": "That is not a Perseva pairing code. In Perseva on your server, open Settings → Computers, choose Create code under This server, and scan the code shown there.",
  "no-address": "That code does not say where your server is. Type its address instead.",
  "no-code": "Type the pairing code Perseva shows.",
  "computer-link": "That code is for pairing with a computer on the same Wi-Fi. This app connects to a Perseva server by its address: use the code from Settings → Computers → This server on the server itself.",
};

let trying = null;
/** Counts the connections started. A slow answer to one the person has left (Use another server, a new scan) is dropped. */
let flow = 0;

function welcome(problem = "") {
  show("welcome");
  say("welcome-problem", problem);
}

function trouble(title, detail, retry) {
  el("trouble-title").textContent = title;
  el("trouble-detail").textContent = detail;
  trying = retry;
  show("trouble");
}

async function openSaved(saved) {
  const label = serverLabel(saved.origin, saved.name);
  el("connecting-title").textContent = `Opening ${label}…`;
  el("connecting-detail").textContent = "";
  show("connecting");
  const mine = ++flow;
  const state = await shell.check(saved.origin);
  if (mine !== flow) return;
  if (state === "signed-in") return shell.open(saved.origin).catch(() => welcome());
  if (state === "signed-out") {
    await shell.forget();
    return welcome(`This phone was signed out of ${label}. Pair it again.`);
  }
  trouble(`Can't reach ${label}`, "Check that the server is running and that this phone is online.", () => openSaved(saved));
}

async function pair(found) {
  const label = serverLabel(found.origin, found.name);
  el("connecting-title").textContent = `Connecting to ${label}…`;
  el("connecting-detail").textContent = "";
  show("connecting");
  const mine = ++flow;
  // One name for this attempt and its retries, so the server can answer again for a code whose first answer was lost.
  found.attemptId ??= globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  const result = await shell.pair(found.origin, found.code, found.name, found.attemptId);
  if (mine !== flow) {
    // The person chose another server while this one was answering: a pairing that went through anyway is undone.
    if (result.ok) await shell.forget();
    return;
  }
  if (result.ok) return shell.open(found.origin).catch(() => welcome());
  if (result.unreachable) return trouble(`Can't reach ${label}`, "Check the address, that the server is running, and that this phone is online.", () => pair(found));
  welcome(result.error || "The server did not accept that code. Codes last two minutes and work once: make a new one and try again.");
}

el("scan").addEventListener("click", async () => {
  say("welcome-problem", "");
  const scanned = await shell.scan();
  if (scanned === null) return;
  if (typeof scanned !== "string") return welcome("This app is not allowed to use the camera. Allow it for Perseva in the phone's Settings, under Apps, or type the address and code instead.");
  const found = readPairingLink(scanned);
  if (!found.ok) return welcome(PROBLEMS[found.problem]);
  await pair(found);
});

el("show-typed").addEventListener("click", () => { say("typed-problem", ""); show("typed"); el("address").focus(); });
el("typed-back").addEventListener("click", () => welcome());
el("typed-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const pasted = readPairingLink(el("address").value);
  const found = pasted.ok ? pasted : readTyped(el("address").value, el("code").value);
  if (!found.ok) return say("typed-problem", found.problem === "no-address" ? "Type your server's address, for example bots.example.com." : PROBLEMS[found.problem]);
  await pair(found);
});

el("trouble-retry").addEventListener("click", () => trying?.());
for (const id of ["trouble-change", "connecting-change"]) {
  el(id).addEventListener("click", async () => { flow += 1; await shell.forget(); welcome(); });
}

// The phone's Back button, asked by the app (MainActivity): from the typed form it returns to the first screen.
window.__persevaBack = () => {
  if (el("typed").hidden) return false;
  welcome();
  return true;
};

const saved = await shell.saved();
if (saved) await openSaved(saved);
else welcome();
