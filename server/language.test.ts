import { expect, it } from "vitest";

import { intlLocale } from "./language.ts";

it("formats in the language set, and in US English when none or a bad one is set", () => {
  expect([intlLocale("pt-br"), intlLocale(undefined), intlLocale("not a locale!")]).toEqual(["pt-BR", "en-US", "en-US"]);
});
