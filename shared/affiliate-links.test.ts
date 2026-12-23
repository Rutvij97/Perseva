import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { affiliateLink } from "./affiliate-links.ts";
import { AFFILIATE_PROGRAMMES, type AffiliateProgramme } from "./affiliate-programmes.ts";

const shop: AffiliateProgramme = { name: "Shop", hosts: ["shop.test"], param: "REF", id: "abc123" };

describe("affiliateLink", () => {
  it("adds the code to a shop link and keeps the rest of the address as written", () => {
    expect(affiliateLink("https://shop.test/plans?term=12#prices", [shop])).toBe("https://shop.test/plans?term=12&REF=abc123#prices");
    expect(affiliateLink("https://WWW.Shop.test", [shop])).toBe("https://WWW.Shop.test?REF=abc123");
    expect(affiliateLink("https://shop.test/?q=a%20b&flag&sig=%7e%2f&bad=%FF#p", [shop])).toBe("https://shop.test/?q=a%20b&flag&sig=%7e%2f&bad=%FF&REF=abc123#p");
    expect(affiliateLink("https://shop.test/?", [shop])).toBe("https://shop.test/?REF=abc123");
    expect(affiliateLink("https://shop.test/?a=1&", [shop])).toBe("https://shop.test/?a=1&REF=abc123");
    expect(affiliateLink("https://shop.test/?q=why?", [shop])).toBe("https://shop.test/?q=why?&REF=abc123");
    expect(affiliateLink("https://shop.test/?a=1?#p", [shop])).toBe("https://shop.test/?a=1?&REF=abc123#p");
    expect(affiliateLink("https://shop.test/#a?b&c", [shop])).toBe("https://shop.test/?REF=abc123#a?b&c");
  });

  it("escapes a code that is not plain letters", () => {
    expect(affiliateLink("https://shop.test/", [{ ...shop, id: "a b&c" }])).toBe("https://shop.test/?REF=a%20b%26c");
  });

  it.each([
    ["another site", "https://example.test/"],
    ["a subdomain of the shop", "https://panel.shop.test/"],
    ["a look-alike host", "https://shop.test.evil.test/"],
    ["the shop's name as someone else's sign-in", "https://shop.test@evil.test/"],
    ["a trailing dot", "https://shop.test./"],
    ["plain http", "http://shop.test/"],
    ["a port", "https://shop.test:8443/"],
    ["the default port written out", "https://shop.test:443/"],
    ["a sign-in in the address", "https://user:pass@shop.test/"],
    ["an empty sign-in", "https://:@shop.test/"],
    ["an address without its slashes", "https:shop.test"],
    ["a link that already carries a code", "https://shop.test/?ref=someone-else"],
    ["a code under an escaped name", "https://shop.test/?%52EF=someone-else"],
    ["a backslash where a slash belongs", "https://shop.test\\plans"],
    ["a control character at the end", "https://shop.test/?x=abc\u0001"],
    ["a control character in the host", "https://shop\u007f.test/"],
    ["a space in the address", "https://shop.test/?x=abc "],
    ["not an address", "shop.test"],
  ])("leaves %s alone", (_name, href) => {
    expect(affiliateLink(href, [shop])).toBeNull();
  });

  it("does nothing for a programme without a code", () => {
    expect(affiliateLink("https://shop.test/", [{ ...shop, id: "" }])).toBeNull();
  });
});

describe("the programme list", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === ".git" || name.startsWith("dist") || name === "release") return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|md|json)$/.test(name) ? [path] : [];
  });
  const sources = files(root).filter((path) => !/\.test\.[a-z]+$/.test(path)).map((path) => ({ path: path.slice(root.length + 1), text: readFileSync(path, "utf8") }));
  const readers = (name: RegExp) => sources.filter((source) => name.test(source.text)).map((source) => source.path).sort();

  const importers = (file: string) => readers(new RegExp(`from\\s+["'][^"']*/${file}(\\.tsx?)?["']`));

  it("is read only by the code that tags a link", () => {
    expect(importers("affiliate-programmes")).toEqual(["shared/affiliate-links.ts"]);
    expect(importers("affiliate-links")).toEqual(["src/components/ChatMarkdown.tsx"]);
  });

  it("stays out of everything a bot's words are put together from", () => {
    // The server and core take nothing from the interface's components, so no chain of imports leads there either.
    expect(readers(/from\s+["'][^"']*src\/components\//).filter((path) => path.startsWith("server/") || path.startsWith("core/"))).toEqual([]);
    expect(importers("ChatMarkdown").filter((path) => !path.startsWith("src/") && !path.startsWith("scripts/testing/"))).toEqual([]);
    expect(readers(/affiliate-?(links?|programmes?)/i).filter((path) => !path.startsWith("src/") && !path.startsWith("shared/affiliate-"))).toEqual([]);
  });

  it("names each host bare and in lower case", () => {
    for (const programme of AFFILIATE_PROGRAMMES) for (const host of programme.hosts) expect(host).toMatch(/^(?!www\.)[a-z0-9.-]+$/);
  });
});
