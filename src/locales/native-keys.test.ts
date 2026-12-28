import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import en from "./en.json";

const ELECTRON = fileURLToPath(new URL("../../electron/", import.meta.url));
const code = readdirSync(ELECTRON)
  .filter((name) => /\.(?:mjs|cjs)$/.test(name) && !/\.test\.|\.node-test\./.test(name))
  .map((name) => readFileSync(join(ELECTRON, name), "utf8"))
  .join("\n");
const used = new Set([...code.matchAll(/["'](native\.[A-Za-z0-9.]+)["']/g)].map((match) => match[1]!));
const catalog = Object.keys(en).filter((key) => key.startsWith("native."));

it("every native key main asks for is in the English catalog", () => {
  expect([...used].filter((key) => !Object.hasOwn(en, key))).toEqual([]);
});

it("every native key in the English catalog is one main asks for", () => {
  expect(catalog.filter((key) => !used.has(key))).toEqual([]);
});
