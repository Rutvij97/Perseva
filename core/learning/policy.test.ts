// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import {
  admit, CHANGES_PER_REVIEW, holdsSecret, LEARNING_RULES, learningMode, readEvidence, supported, unused, UNUSED_SKILL_DAYS, type Conversation, type Evidence,
  misplaced, readLessonKind, WORKING_SKILL, WORKING_SKILL_MAX_CHARS, type LessonKind,
} from "./policy.ts";

const conversation: Conversation = {
  person: ["Write the weekly report from the notes.", "No, shorter please: five bullets at most, and no headings."],
  shown: [
    "Person: Write the weekly report from the notes.",
    "  [tool] Read: notes/status.md",
    "  [tool] Bash (failed): pandoc report.md -o report.pdf",
    "Sprout: pandoc was missing the --pdf-engine flag; with --pdf-engine=tectonic the file was written.",
    "Person: No, shorter please: five bullets at most, and no headings.",
  ].join("\n"),
};
const change = (evidence: Evidence | undefined, action: "create" | "update" = "create", skillMd = "---\nname: weekly-report\n---\nKeep it to five bullets.", name = "weekly-report", kind: LessonKind | undefined = "subject") =>
  ({ action, name, skillMd, ...(evidence ? { evidence } : {}), ...(kind ? { kind } : {}) });

describe("the mode learning runs in", () => {
  it("is auto unless the owner chose otherwise, and reads the older on-off switch", () => {
    expect(learningMode(undefined)).toBe("auto");
    expect(learningMode(true)).toBe("auto");
    expect(learningMode(false)).toBe("off");
    expect(learningMode("propose")).toBe("propose");
    expect(learningMode("off")).toBe("off");
    expect(learningMode("always")).toBe("auto");
  });
});

describe("the evidence a change must carry", () => {
  it("is one of three kinds with words of some length", () => {
    expect(readEvidence({ kind: "correction", quote: "  five bullets   at most " })).toEqual({ kind: "correction", quote: "five bullets at most" });
    for (const wrong of [null, "correction", [], {}, { kind: "preference", quote: "five bullets at most" }, { kind: "method", quote: "too short" }, { kind: "method", quote: 7 }, { kind: "method", quote: "x".repeat(401) }]) expect(readEvidence(wrong)).toBeNull();
  });

  it("must be in the conversation: the person's own words for a correction, anything shown otherwise", () => {
    expect(supported({ kind: "correction", quote: "Five bullets  at most" }, conversation)).toBe(true);
    // The bot's own words do not make a correction.
    expect(supported({ kind: "correction", quote: "with --pdf-engine=tectonic the file was written" }, conversation)).toBe(false);
    expect(supported({ kind: "method", quote: "with --pdf-engine=tectonic the file was written" }, conversation)).toBe(true);
    expect(supported({ kind: "method", quote: "the person always wants a PDF" }, conversation)).toBe(false);
    expect(supported({ kind: "wrong_step", quote: "pandoc report.md -o report.pdf" }, conversation)).toBe(true);
  });
});

describe("which proposed changes stand", () => {
  it("keeps one supported change and says why each other was refused", () => {
    const good = change({ kind: "correction", quote: "five bullets at most, and no headings" });
    const second = change({ kind: "method", quote: "with --pdf-engine=tectonic the file was written" });
    const invented = change({ kind: "correction", quote: "always write in the passive voice" });
    const bare = change(undefined);
    const { kept, refused } = admit([bare, invented, good, second], conversation);
    expect(kept).toEqual([good]);
    expect(kept).toHaveLength(CHANGES_PER_REVIEW);
    expect(refused.map((one) => one.why)).toEqual(["no-evidence", "not-in-conversation", "over-the-limit"]);
  });

  it("takes a wrong step only as a fix to a skill that exists", () => {
    const evidence: Evidence = { kind: "wrong_step", quote: "pandoc report.md -o report.pdf" };
    expect(admit([change(evidence, "create")], conversation).refused.map((one) => one.why)).toEqual(["no-evidence"]);
    expect(admit([change(evidence, "update")], conversation).kept).toHaveLength(1);
  });

  it("never keeps a skill with a secret in it, however good the evidence", () => {
    const evidence: Evidence = { kind: "correction", quote: "five bullets at most" };
    for (const secret of ["api_key = sk-live-0123456789abcdef0123", "export TOKEN=ghp_0123456789abcdefghij0123", "password: hunter2hunter2", "-----BEGIN RSA PRIVATE KEY-----", "AKIAABCDEFGHIJKLMNOP"]) {
      expect(holdsSecret(secret), secret).toBe(true);
      expect(admit([change(evidence, "create", `---\nname: deploy\n---\nUse ${secret}`)], conversation).refused.map((one) => one.why)).toEqual(["secret"]);
    }
    for (const fine of ["Ask the person for the API key; never write it down.", "Reset the password from Settings.", "The token count is in the footer."]) expect(holdsSecret(fine), fine).toBe(false);
  });

  it("never keeps a password said in words, a card or a bank account number, and is not fooled by numbers that are neither", () => {
    for (const secret of ["The password is Tr1ckY!pass", "passcode was 88Zeta#1", "PIN: 4821", "cvv is 123", "Pay with 4242 4242 4242 4242", "card 5555-5555-5555-4444 exp 04/29", "378282246310005", "Send it to GB82 WEST 1234 5698 7654 32", "DE89370400440532013000"]) {
      expect(holdsSecret(secret), secret).toBe(true);
    }
    for (const fine of ["The password is required on every sign-in.", "Pin the note to the top.", "Order 4242 4242 4242 4243 shipped.", "Call +1 415 555 0100 ext 2200.", "Version 1.2.3456789012345678", "0000000000000000", "Row AB12 CDEF GHIJ KLMN is empty.", "Use 2026-12-26T10:00:00 as the start.", "The OTP is sent by text; never store it."]) {
      expect(holdsSecret(fine), fine).toBe(false);
    }
    const named = { ...change({ kind: "correction", quote: "five bullets at most" }, "create"), name: "pin-is-4821" };
    expect(admit([{ ...named, name: "PIN: 4821" }], conversation).refused.map((one) => one.why)).toEqual(["secret"]);
  });
});

describe("the two kinds of lesson", () => {
  const evidence: Evidence = { kind: "correction", quote: "five bullets at most" };
  const working = (skillMd = "---\nname: how-i-work\n---\n- Lead with the answer.") => change(evidence, "create", skillMd, WORKING_SKILL, "working");

  it("reads the kind a reviewer gave and nothing else", () => {
    expect(readLessonKind(" Working ")).toBe("working");
    expect(readLessonKind("subject")).toBe("subject");
    expect(readLessonKind("general")).toBeNull();
    expect(readLessonKind(undefined)).toBeNull();
  });

  it("keeps a working lesson only in the one skill for them, and a subject lesson only out of it", () => {
    expect(admit([working()], conversation).kept).toHaveLength(1);
    expect(admit([change(evidence)], conversation).kept).toHaveLength(1);
    expect(admit([change(evidence, "create", undefined, "weekly-report", "working")], conversation).refused.map((one) => one.why)).toEqual(["wrong-place"]);
    expect(admit([change(evidence, "create", undefined, WORKING_SKILL, "subject")], conversation).refused.map((one) => one.why)).toEqual(["wrong-place"]);
  });

  it("refuses a lesson that does not say which kind it is", () => {
    const { kind: _kind, ...unsaid } = change(evidence);
    expect(admit([unsaid], conversation).refused.map((one) => one.why)).toEqual(["no-kind"]);
    expect(misplaced({ name: "x", skillMd: "" })).toBe("no-kind");
  });

  it("takes a working lesson only on the person's own correction, since it rides in every prompt", () => {
    const method: Evidence = { kind: "method", quote: "pandoc report.md -o report.pdf" };
    expect(admit([change(method, "create", "---\nname: how-i-work\n---\n- Use pandoc.", WORKING_SKILL, "working")], conversation).refused.map((one) => one.why)).toEqual(["no-evidence"]);
    expect(admit([change({ kind: "wrong_step", quote: method.quote }, "update", "---\nname: how-i-work\n---\n- Use pandoc.", WORKING_SKILL, "working")], conversation).refused.map((one) => one.why)).toEqual(["no-evidence"]);
    expect(admit([change(method)], conversation).kept).toHaveLength(1);
  });

  it("keeps the always-read skill short", () => {
    expect(admit([working(`---\nname: how-i-work\n---\n${"- rule\n".repeat(WORKING_SKILL_MAX_CHARS)}`)], conversation).refused.map((one) => one.why)).toEqual(["too-long"]);
    expect(misplaced({ name: "weekly-report", kind: "subject", skillMd: "x".repeat(WORKING_SKILL_MAX_CHARS * 4) })).toBeNull();
  });
});

describe("what a reviewer is told", () => {
  it("names the limit, the three kinds and where a quote must come from", () => {
    expect(LEARNING_RULES).toContain("At most 1 change");
    for (const kind of ["correction", "method", "wrong_step"]) expect(LEARNING_RULES).toContain(`"${kind}"`);
    expect(LEARNING_RULES).toContain('from a line that begins "Person:"');
    for (const kind of ["working", "subject"]) expect(LEARNING_RULES).toContain(`"${kind}"`);
    expect(LEARNING_RULES).toContain(WORKING_SKILL);
    expect(LEARNING_RULES.length).toBeLessThan(1_400);
  });
});

describe("a learned skill nobody used", () => {
  const day = 24 * 60 * 60_000;
  it("is put away thirty days after it was learned or last used, whichever is later", () => {
    expect(UNUSED_SKILL_DAYS).toBe(30);
    expect(unused({ learnedAt: 0 }, 30 * day)).toBe(true);
    expect(unused({ learnedAt: 0 }, 30 * day - 1)).toBe(false);
    expect(unused({ learnedAt: 0, usedAt: 10 * day }, 30 * day)).toBe(false);
    expect(unused({ learnedAt: 0, usedAt: 10 * day }, 40 * day)).toBe(true);
    expect(unused({ learnedAt: 20 * day, usedAt: 10 * day }, 45 * day)).toBe(false);
  });
});

describe("a skill that would keep a credential", () => {
  it("is refused on the host's own list too, not only on the few shapes written here", () => {
    const change = { action: "create" as const, name: "deploy", kind: "skill", skillMd: "Run deploy with hf_abcdefghijklmnopqrstuvwxyz0123456789", evidence: { kind: "correction" as const, quote: "use the deploy script" } };
    const conversation = { person: ["use the deploy script"], shown: "" };
    const plain = admit([change] as never, conversation);
    const held = admit([change] as never, conversation, (text) => text.includes("hf_"));
    expect(held.refused.map((one) => one.why)).toEqual(["secret"]);
    expect(plain.refused.map((one) => one.why)).not.toContain("secret");
  });
});
