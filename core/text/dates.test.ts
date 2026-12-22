// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { dateWords } from "./dates.ts";

describe("the dates a text names", () => {
  it("are the same word however the date was written, in the three languages kept whole", () => {
    for (const written of ["2030-07-03", "2030-7-3", "3 July 2030", "3rd of July 2030", "July 3, 2030", "July 3rd 2030", "Jul 3, 2030", "3. Juli 2030", "3 de julho de 2030", "3 JULY 2030"]) {
      expect(dateWords(`We decided it on ${written}, in the afternoon.`), written).toEqual(["date20300703"]);
    }
    expect(dateWords("1. März 2031")).toEqual(["date20310301"]);
    expect(dateWords("15 de março de 2031")).toEqual(["date20310315"]);
  });

  it("gives every date of a text once", () => {
    expect(dateWords("From 2030-05-20 to 11 June 2030, and again on 20 May 2030.")).toEqual(["date20300520", "date20300611"]);
  });

  it("takes no date from what is not one", () => {
    for (const text of ["", "version 2030-07", "03/07/2030", "in July 2030", "the 3 of us in 2030", "July 45, 2030", "2030-13-01", "may 3 2030x", "x2030-07-03", "Maya 3 2030"]) {
      expect(dateWords(text), text).toEqual([]);
    }
  });
});
