// Copyright (c) 2026 the Perseva authors.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

import en from "../../src/locales/en.json" with { type: "json" };
import de from "../../src/locales/de.json" with { type: "json" };
import { addServerLinePacks } from "../server-lines.ts";
import { PORTAL_WORDS, portalLanguage, portalPage, portalPageHeaders } from "./portal-page.ts";

const words = (html: string) => JSON.parse(/<script type="application\/json" id="words">(.*?)<\/script>/s.exec(html)![1]!) as Record<string, string>;
const script = (html: string) => /<script nonce="[^"]+">(.*?)<\/script>/s.exec(html)![1]!;

describe("the client's page", () => {
  it("is one document that fetches nothing from anywhere else", () => {
    const html = portalPage("en", "n0nce");
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<(link|img|iframe|object|embed|form)\b/i);
    expect(html).not.toMatch(/\son\w+=/i);
    expect([...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0])).toEqual(['<script type="application/json" id="words">', '<script nonce="n0nce">']);
    expect([...html.matchAll(/<style\b[^>]*>/g)].map((m) => m[0])).toEqual(['<style nonce="n0nce">']);
  });

  it("tells the browser to run only its own script, talk only to where it came from, and be framed by nobody", () => {
    const headers = portalPageHeaders("abc");
    expect(headers["content-security-policy"]).toBe("default-src 'none'; script-src 'nonce-abc'; style-src 'nonce-abc'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    expect(headers).toMatchObject({ "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "x-frame-options": "DENY" });
  });

  it("takes every word from the language packs, in the reader's language, and English where a language has none", () => {
    addServerLinePacks({ de });
    const english = words(portalPage("en", "n"));
    expect(Object.keys(english)).toHaveLength(PORTAL_WORDS.length);
    for (const key of PORTAL_WORDS) expect(english[key.slice("server.portal.".length)]).toBe((en as Record<string, string>)[key]);
    const german = words(portalPage("de-at", "n"));
    expect(german.signOut).toBe("Abmelden");
    expect(portalPage("de", "n")).toContain("<title>Mit Ihnen geteilt</title>");
    expect(words(portalPage("xx", "n")).signOut).toBe("Sign out");
  });

  it("uses every word it carries and asks for none it does not", () => {
    const code = script(portalPage("en", "n"));
    const carried = new Set(Object.keys(words(portalPage("en", "n"))));
    const asked = [...code.matchAll(/\b(?:t|message|signedOut)\("(\w+)"/g)].map((m) => m[1]!);
    expect(asked.length).toBeGreaterThan(25);
    expect([...new Set(asked)].filter((word) => !carried.has(word))).toEqual([]);
    const literals = new Set([...code.matchAll(/"(\w+)"/g)].map((m) => m[1]!));
    carried.delete("needsScript");
    expect([...carried].filter((word) => !literals.has(word))).toEqual([]);
  });

  it("is a script that parses, never writes markup from text, and keeps nothing in the browser that a script can read", () => {
    const code = script(portalPage("en", "n"));
    expect(() => new vm.Script(code)).not.toThrow();
    for (const unsafe of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function", "document.cookie", "localStorage", "sessionStorage", "indexedDB", "x-portal-session"]) expect(code, unsafe).not.toContain(unsafe);
    expect(code).toContain('credentials: "same-origin"');
    expect(code).not.toContain('credentials: "include"');
  });

  it("carries words that cannot end the script element or start markup, whatever a translation holds", () => {
    addServerLinePacks({ zz: { "server.portal.title": "</script><script>alert(1)</script> & <b>", "server.portal.needsScript": "<img src=x>" } });
    const html = portalPage("zz", "n");
    expect(html.match(/<\/script>/g)).toHaveLength(2);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    expect(words(html).title).toBe("</script><script>alert(1)</script> & <b>");
  });

  it("reads the first language a browser asks for, and English for anything odd", () => {
    expect(portalLanguage("pt-BR,pt;q=0.9,en;q=0.8")).toBe("pt-br");
    expect(portalLanguage("de")).toBe("de");
    expect(portalLanguage(undefined)).toBe("en");
    expect(portalLanguage("*")).toBe("en");
    expect(portalLanguage('"><script>')).toBe("en");
  });

  it("is listed with the product's own files", () => {
    expect(readFileSync(new URL("./portal-page.ts", import.meta.url), "utf8").startsWith("// Copyright (c) 2026 the Perseva authors.")).toBe(true);
  });
});
