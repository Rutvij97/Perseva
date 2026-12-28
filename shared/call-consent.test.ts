import { describe, expect, it } from "vitest";

import { spokenConsent } from "./call-consent.ts";

describe("spokenConsent", () => {
  it("reads a clear yes or no at the start of the answer", () => {
    expect(spokenConsent("Yes, go ahead")).toBe("allow");
    expect(spokenConsent("okay")).toBe("allow");
    expect(spokenConsent("No, don't do that")).toBe("deny");
    expect(spokenConsent("cancel it")).toBe("deny");
  });

  it("takes a no after a soft yes as a no, and a yes that is taken back or questioned as no answer", () => {
    for (const said of ["Okay stop", "ok, no", "sure, don't", "Yes. No, cancel", "fine, never mind, stop"]) expect(spokenConsent(said), said).toBe("deny");
    for (const said of ["Okay, wait, what does it delete?", "yes but not the second file", "sure, only the first one", "ok why?"]) expect(spokenConsent(said), said).toBeNull();
    for (const said of ["Okay", "Yes please", "Sure, go ahead", "ok do it", "yes, approve it", "Yes, that's fine.", "sure, you can", "Okay, sounds good!"]) expect(spokenConsent(said), said).toBe("allow");
    // Politeness alone is not an answer.
    for (const said of ["thanks", "Thank you.", "please", "Please, thanks"]) expect(spokenConsent(said), said).toBeNull();
    expect(spokenConsent("Yes, thanks")).toBe("allow");
    // A condition, a pause for thought or anything else after the yes is not permission for the action as shown.
    for (const said of ["Yes, if it deletes the temp folder alone", "Sure, let me think", "yes for the first file", "ok and then email it to Dana", "yes delete everything"]) expect(spokenConsent(said), said).toBeNull();
  });

  it("drops leading filler words", () => {
    expect(spokenConsent("uh, yes")).toBe("allow");
    expect(spokenConsent("Hmm... no")).toBe("deny");
  });

  it("never reads consent from a sentence that only contains the word", () => {
    expect(spokenConsent("I'm not sure")).toBeNull();
    expect(spokenConsent("what does it want to do? sure, maybe")).toBeNull();
    expect(spokenConsent("")).toBeNull();
    expect(spokenConsent("yesterday was fine")).toBeNull();
  });

  // On a Live call the microphone stays open while the voice speaks; Take turns
  // closes it while the bot talks and keeps its rule.
  describe("on a Live call", () => {
    it("does not take a hedging okay, sure or fine as a yes", () => {
      for (const said of ["okay", "OK.", "ok", "sure", "fine", "Okay... wait, what does it delete?", "okay I need your permission to run a command"]) {
        expect(spokenConsent(said, "live"), said).toBeNull();
      }
    });

    it("still reads a clear yes or no, after a hedge or filler", () => {
      expect(spokenConsent("yes", "live")).toBe("allow");
      expect(spokenConsent("Okay, yes", "live")).toBe("allow");
      expect(spokenConsent("sure, go ahead", "live")).toBe("allow");
      expect(spokenConsent("uh, do it", "live")).toBe("allow");
      expect(spokenConsent("okay no", "live")).toBe("deny");
      expect(spokenConsent("no", "live")).toBe("deny");
      expect(spokenConsent("fine, don't", "live")).toBe("deny");
    });

    it("does not grant a qualified, corrected or questioning yes", () => {
      for (const said of ["yes, but do not delete it", "yes — wait, no", "yes, what does that delete?", "yes, only if you make a backup"]) {
        expect(spokenConsent(said, "live"), said).toBeNull();
      }
      expect(spokenConsent("Yes, go ahead.", "live")).toBe("allow");
      expect(spokenConsent("yes please", "live")).toBe("allow");
    });

    it("leaves take turns as it was", () => {
      expect(spokenConsent("okay")).toBe("allow");
      expect(spokenConsent("sure", "turns")).toBe("allow");
      expect(spokenConsent("fine")).toBe("allow");
    });
  });
});
