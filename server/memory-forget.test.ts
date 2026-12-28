import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { withoutMentionedLines } from "./about-me.ts";
import { passageMatcher } from "./memory-entries.ts";
import { forgetInNotes, withoutLogLines, withoutMentions } from "./memory-forget.ts";
import { appendMemoryLog, listMemoryTopics, readMemoryText, updateMemory, workspaceDir, writeMemoryTopic } from "./workspace.ts";

const mentions = (passage: string) => passageMatcher(passage)!;

describe("passageMatcher", () => {
  it("matches whole words however the note was typed, and refuses a passage too short to name anything", () => {
    expect(mentions("IST")("The person is in India (IST)")).toBe(true);
    expect(mentions("IST")("The person sees a dentist on Fridays")).toBe(false);
    expect(mentions("short answers")("The person prefers SHORT   answers.")).toBe(true);
    expect(mentions("I'm vegetarian")("I’m vegetarian")).toBe(true);
    expect(passageMatcher("ab")).toBeNull();
    expect(passageMatcher(" - ")).toBeNull();
  });
});

describe("withoutMentions", () => {
  it("drops a dated entry by its fact, never by the chat it came from", () => {
    const notes = [
      '- 2026-10-27 · from chat "Remember: short answers" (noticed) · The person is in India (IST)',
      '- 2026-10-27 · from chat "Remember: short answers" (noticed) · The person prefers short answers',
      "- 2026-10-01 · ~~The person likes long answers~~ · superseded 2026-10-27",
    ].join("\n");
    expect(withoutMentions(notes, mentions("short answers"))).toEqual({
      text: '- 2026-10-27 · from chat "Remember: short answers" (noticed) · The person is in India (IST)\n- 2026-10-01 · ~~The person likes long answers~~ · superseded 2026-10-27',
      removed: ["The person prefers short answers"],
    });
    expect(withoutMentions(notes, mentions("long answers")).removed).toEqual(["The person likes long answers"]);
  });

  it("drops a dated entry whole when the passage is on a line under it", () => {
    const notes = [
      "- 2026-10-27 · The person's gym locker",
      "  code MOSS-42, second row",
      "- 2026-10-28 · The person ships on Thursdays",
    ].join("\n");
    const kept = withoutMentions(notes, mentions("MOSS-42"));
    expect(kept.text).toBe("- 2026-10-28 · The person ships on Thursdays");
    expect(kept.removed).toEqual(["The person's gym locker"]);
  });

  it("keeps a topic's frontmatter and headings, and drops a hand-written line that mentions it", () => {
    const topic = "---\ntitle: work\naliases: [IST, hours]\n---\n# Hours\n- Works in IST, 10 to 7\n- Ships on Thursdays\n";
    expect(withoutMentions(topic, mentions("IST"))).toEqual({
      text: "---\ntitle: work\naliases: [IST, hours]\n---\n# Hours\n- Ships on Thursdays\n",
      removed: ["Works in IST, 10 to 7"],
    });
  });
});

describe("withoutMentionedLines", () => {
  it("drops About me lines, learned or written, by their fact and never by the bot that learned them", () => {
    const aboutMe = "I live in Pune.\nI like short answers.\n- 2026-10-27 · learned by Short Answers Bot · The person is in India (IST)\n- 2026-10-27 · learned by Scout · The person prefers short answers";
    expect(withoutMentionedLines(aboutMe, mentions("short answers"))).toEqual({
      text: "I live in Pune.\n- 2026-10-27 · learned by Short Answers Bot · The person is in India (IST)",
      removed: ["I like short answers.", "The person prefers short answers"],
    });
  });
});

describe("forgetting, in the daily log", () => {
  const log = [
    '- 07:17 · from chat "Keep this for the long term: the garage door co…" · OK. [tools: mcp__agents__memory_update]',
    '- 07:18 · from chat "Before" · The garage door code is **77319**.',
    '- 07:19 · from chat "Errands" · Told the fitter it is 77319, on 2026-11-16.',
    '- 07:20 · from chat "Errands" · Booked the fitter for 2026-11-20.',
  ].join("\n");

  it("drops the lines that name it and the lines that carry a removed note's value, and no line for a year or a date", () => {
    const kept = withoutLogLines(log, mentions("garage door code"), ["The garage door code is 77319, set on 2026-11-16"]);
    expect(kept.split("\n")).toEqual([log.split("\n")[0], log.split("\n")[3]]);
    expect(withoutLogLines(log, mentions("fitter visit"), [])).toBe(log);
  });

  it("is reached by a forget: what the bot said about it earlier is not there to be read back", () => {
    const bot = "bot-forget-log-test";
    updateMemory(bot, { action: "append", text: "The garage door code is 77319" }, { source: "chat" });
    const day = new Date(2026, 10, 16, 7, 18);
    appendMemoryLog(bot, "The garage door code is **77319**.", { now: day, source: 'chat "Before"' });
    appendMemoryLog(bot, "Booked the fitter.", { now: day, source: 'chat "Errands"' });
    expect(forgetInNotes(bot, mentions("garage door code"))).toEqual(["The garage door code is 77319"]);
    const after = readMemoryText(join(workspaceDir(bot), "memory", "log", "2026-11-16.md"));
    expect(after).not.toContain("77319");
    expect(after).toContain("Booked the fitter.");
  });
});

describe("forgetting, in a topic note", () => {
  const header = "---\ntitle: bluefin\naliases: [staging project]\n---\n\n";

  it("removes a topic left with nothing in it, so its title stops naming what was forgotten", () => {
    const bot = "bot-forget-topic-test";
    writeMemoryTopic(bot, "bluefin.md", `${header}- 2026-12-24 · from chat "Names" · The staging project is called Bluefin.\n`);
    writeMemoryTopic(bot, "clients.md", "---\ntitle: clients\n---\n\n- 2026-12-24 · from chat \"Names\" · Bluefin is due in March.\n- 2026-12-24 · from chat \"Names\" · Invoices go out on the 1st.\n");
    expect(forgetInNotes(bot, mentions("Bluefin"))).toEqual(["The staging project is called Bluefin.", "Bluefin is due in March."]);
    expect(listMemoryTopics(bot).map((topic) => topic.name)).toEqual(["clients.md"]);
    expect(readMemoryText(join(workspaceDir(bot), "memory", "clients.md"))).toContain("Invoices go out on the 1st.");
  });
});
