import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
const { createNativeText, englishText } = require("./native-text.cjs");
const CATALOGUE = new URL("../src/locales/en.json", import.meta.url);

function pack(t, words) {
  const dir = mkdtempSync(path.join(tmpdir(), "native-text-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "en.json");
  writeFileSync(file, typeof words === "string" ? words : JSON.stringify(words));
  return file;
}

test("parameters fill in, an unknown key reads as itself, and only main's own keys are kept", (t) => {
  const text = createNativeText({ file: pack(t, { "native.a": "Forget “{name}”", "teamMove.title": "Move {bot} to {team}?", "place.local": "This computer", "chat.other": "not main's", "native.n": 4 }) });
  assert.equal(text.t("native.a", { name: "Studio" }), "Forget “Studio”");
  assert.equal(text.t("native.a"), "Forget “{name}”", "a missing parameter stays as written");
  assert.equal(text.t("teamMove.title", { bot: "Atlas", team: "Acme" }), "Move Atlas to Acme?");
  assert.equal(text.t("place.local"), "This computer");
  assert.equal(text.t("chat.other"), "chat.other", "the page's own keys are not held in main");
  assert.equal(text.t("native.n"), "native.n", "only text is a word");
  assert.equal(text.t("native.missing"), "native.missing");
});

test("a catalogue that cannot be read leaves every key reading as itself, and is read only once", (t) => {
  assert.equal(createNativeText({ file: pack(t, "{ not json") }).t("native.a"), "native.a");
  let reads = 0;
  const text = createNativeText({ file: "/unused", files: { readFileSync: () => { reads += 1; return JSON.stringify({ "native.a": "A" }); } } });
  assert.equal(text.t("native.a"), "A");
  assert.equal(text.t("native.a"), "A");
  assert.equal(reads, 1);
});

test("the shipped catalogue: main reads every native key and the controls it shares with the page", () => {
  const en = JSON.parse(readFileSync(CATALOGUE, "utf8"));
  const keys = Object.keys(en).filter((key) => key.startsWith("native."));
  assert.ok(keys.length > 100);
  for (const key of keys) assert.equal(englishText.t(key), en[key], key);
  const controls = ["rail.thisComputer", "rail.remove", "cloudHome.tryAgain", "computer.windows.start", "mcp.turnOn", "cloudSetup.myCloud", "computer.badge.local"];
  assert.deepEqual(controls.map((key) => englishText.t(key)), ["This computer", "Remove from list", "Try again", "Start screen control", "Turn on", "My Cloud", "this computer"]);
});

test("dates follow this computer's own English and no other language; lists read in English", () => {
  const tag = (system) => createNativeText({ system }).intlTag();
  assert.equal(tag(() => "en-GB"), "en-GB");
  assert.equal(tag(() => "en_AU".replace("_", "-")), "en-AU");
  for (const other of ["pt-BR", "de", "", null, "not a tag"]) assert.equal(tag(() => other), "en", String(other));
  assert.equal(tag(() => { throw new Error("not ready"); }), "en", "before Electron knows the system's locale");
  assert.equal(englishText.listFormat(["Ana", "Bo", "Cy"]), "Ana, Bo and Cy");
  assert.equal(englishText.listFormat(["Ana", "Bo"]), "Ana and Bo");
  assert.equal(englishText.listFormat(["Ana"]), "Ana");
  assert.equal(englishText.listFormat([]), "");
});
