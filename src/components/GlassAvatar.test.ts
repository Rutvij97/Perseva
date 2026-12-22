// Copyright (c) 2026 the Perseva authors.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { stateForBot } from "@/lib/mascot";
import { BotAvatar, botRole } from "./Avatar";
import { glassMood, STRAIN_AFTER_MS, workedMood } from "./GlassAvatar";

const draw = (bot: Record<string, unknown>, props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(BotAvatar, { bot: { color: "chrome", ...bot } as never, size: 56, ...props }));

describe("the glass character as an assistant's avatar", () => {
  it("is what the default assistant is drawn as, in code, and other shapes keep the engine they had", () => {
    expect(draw({})).toContain('class="gc gc-resting');
    expect(draw({})).not.toContain("<image");
    expect(draw({ mascotBody: "star" })).not.toContain('class="gc ');
  });

  it("takes its mood from what the assistant is doing", () => {
    expect(glassMood("working")).toBe("working");
    expect(glassMood("thinking")).toBe("thinking");
    expect(glassMood("searching")).toBe("searching");
    expect(glassMood("alerting")).toBe("failed");
    expect(glassMood("notifying")).toBe("done");
    expect(glassMood("sleeping")).toBe("sleeping");
    expect(glassMood("idle")).toBe("resting");
    expect(glassMood(undefined)).toBe("resting");
    expect(draw({}, { state: "working" })).toContain("gc-working");
    expect(draw({}, { state: "alerting" })).toContain("gc-failed");
  });

  it("strains once a turn has run long, listens while it is written to, asks when it waits on the person, and enjoys a turn that just ended", () => {
    const calm = { runningForMs: null, justFinished: false, writtenTo: false };
    expect(workedMood("working", { ...calm, runningForMs: STRAIN_AFTER_MS - 1 })).toBe("working");
    expect(workedMood("working", { ...calm, runningForMs: STRAIN_AFTER_MS })).toBe("straining");
    expect(workedMood("resting", { ...calm, writtenTo: true })).toBe("listening");
    expect(workedMood("resting", { ...calm, waitingOnPerson: true })).toBe("asking");
    expect(workedMood("resting", { ...calm, justFinished: true })).toBe("done");
    expect(workedMood("failed", { ...calm, justFinished: true, writtenTo: true })).toBe("failed");
    expect(draw({ busy: true, turnStartedAt: Date.now() - STRAIN_AFTER_MS - 1000 }, { state: "working" })).toContain("gc-straining");
    expect(draw({ busy: true, turnStartedAt: Date.now() - 1000 }, { state: "working" })).toContain("gc-working");
    expect(draw({ activity: "waiting-on-you" })).toContain("gc-asking");
  });

  it("reads the role from what the person called the assistant, and wears it", () => {
    expect(botRole({ color: "chrome", chiefOfStaff: true, title: "", description: "" })).toBe("Chief of Staff");
    expect(botRole({ color: "chrome", title: "Head of finance", description: "Keeps the books" })).toBe("Head of finance Keeps the books");
    expect(draw({ title: "Head of finance" })).toContain("gc-glasses");
    expect(draw({ title: "Painter of walls" })).not.toContain("gc-glasses");
  });

  it("is too small at 24 pixels to carry a question mark or what it wears", () => {
    expect(draw({ activity: "waiting-on-you", title: "Head of finance" }, { size: 24 })).not.toMatch(/class="gc-(question|glasses)"/);
    expect(draw({ activity: "waiting-on-you" }, { size: 56 })).toContain('class="gc-question"');
  });

  it("does not rest in a role's mood as the inherited shapes do: a marketing assistant at rest is at rest", () => {
    const marketing = { name: "Mo", title: "Marketing", description: "" };
    expect(stateForBot(marketing)).toBe("idle");
    expect(stateForBot({ ...marketing, mascotBody: "pebble" })).toBe("idle");
    expect(stateForBot({ ...marketing, mascotBody: "star" })).toBe("excited");
    expect(stateForBot({ ...marketing, busy: true })).toBe("working");
  });
});
