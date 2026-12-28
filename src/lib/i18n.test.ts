import { describe, expect, it } from "vitest";

import { applyBrand, DEFAULT_BRAND } from "./brand";
import { intlLocale, t, tFromServer } from "./i18n";
import { en } from "@/locales";

describe("t", () => {
  it("returns the catalog's words", () => {
    expect(t("engines.cloud")).toBe("Cloud");
  });

  it("fills {app} with the product's name, a white-label brand's own name, or the name a caller passes", () => {
    expect(t("routines.runsOn.localHint")).toBe("Starts while Perseva is open here.");
    expect(t("routines.runsOn.localHint", { app: "Acme" })).toBe("Starts while Acme is open here.");
    applyBrand({ brand: { name: "Acme Bots" }, source: "file", file: "/brand.json" });
    try {
      expect(t("routines.runsOn.localHint")).toBe("Starts while Acme Bots is open here.");
    } finally {
      applyBrand({ brand: DEFAULT_BRAND, source: "default", file: "" });
    }
  });

  it("has words for every key, none of them empty", () => {
    expect(Object.entries(en).filter(([, value]) => typeof value !== "string" || !value.trim()).map(([key]) => key)).toEqual([]);
  });
});

describe("tFromServer", () => {
  it("keeps the server's words for a key this build does not carry", () => {
    expect(tFromServer("approval.held.inventedLater", "A note from a newer server.")).toBe("A note from a newer server.");
  });

  it.each(["constructor", "toString", "__proto__"])("rejects inherited catalog property %s", (key) => {
    expect(tFromServer(key, "A note from the server.")).toBe("A note from the server.");
  });

  it("shows a card that carries only text, and nothing when it carries neither", () => {
    expect(tFromServer(undefined, "Routine could not be applied: disk full")).toBe("Routine could not be applied: disk full");
    expect(tFromServer(undefined, undefined)).toBeUndefined();
  });

  it("fills the params, and keeps the server's words when one the template needs is missing", () => {
    expect(tFromServer("chat.notice.cutOffByRestart", "Scout was cut off by a restart; resuming", { name: "Scout" })).toBe("Scout was cut off by a restart; resuming");
    expect(tFromServer("chat.notice.cutOffByRestart", "Scout was cut off by a restart; resuming")).toBe("Scout was cut off by a restart; resuming");
  });

  it("prefers the catalog over stale text saved with an older card", () => {
    expect(tFromServer("approval.held.undelivered", "Auto mode couldn't answer this one.")).toBe(en["approval.held.undelivered"]);
  });
});

describe("intlLocale", () => {
  it("keeps the system region when it is a kind of English", () => {
    expect(intlLocale("en-GB")).toBe("en-GB");
    expect(intlLocale("en-gb")).toBe("en-GB");
  });

  it("is plain English for another language, or a missing, empty or malformed system tag", () => {
    for (const system of [undefined, "", "en-!", "en--US", "!!", "de-DE"]) {
      expect(intlLocale(system), String(system)).toBe("en");
      expect(() => new Intl.DateTimeFormat(intlLocale(system))).not.toThrow();
    }
  });
});
