import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AgendaLine } from "@/lib/agenda";
import type { Automation } from "@/lib/automations";
import { setLocale } from "@/lib/i18n";
import type { RoutineRun } from "@/lib/routines";
import type { Bot } from "@/state/store";

vi.mock("@/components/Avatar", () => ({ BotAvatar: ({ bot }: { bot: Bot }) => createElement("i", { "data-avatar": bot.id }) }));
import { Agenda, dayLabel, inWhen, lineStatus, UpNext } from "./AgendaList";

const now = new Date(2026, 11, 2, 12, 0).getTime();
const at = (hour: number, minute = 0, day = 2) => new Date(2026, 11, day, hour, minute).getTime();
const midnight = (day: number) => new Date(2026, 11, day).getTime();
const line = (over: Partial<AgendaLine> = {}): AgendaLine => ({ id: "l1", at: at(23), routineId: "nightly", name: "Nightly test run", botId: "forge", run: null, needsYou: false, times: 1, ...over });
const run = (status: RoutineRun["status"]) => ({ id: "r", routineId: "nightly", status }) as RoutineRun;
const bots = [{ id: "forge", name: "Forge" }, { id: "scout", name: "Scout" }] as Bot[];

afterEach(() => setLocale("en"));

describe("how soon a time later today is", () => {
  it("counts minutes under an hour and hours after, never less than a minute", () => {
    expect(inWhen(at(12, 20), now)).toBe("in 20 min.");
    expect(inWhen(at(14), now)).toBe("in 2 hr.");
    expect(inWhen(now + 5_000, now)).toBe("in 1 min.");
  });

  it("speaks the app's language", () => {
    setLocale("pt-br");
    expect(inWhen(at(14), now)).toMatch(/2 h/);
  });
});

describe("what a line says at its end", () => {
  it("says how a run went", () => {
    expect(lineStatus(line({ run: run("completed") }), now).kind).toBe("done");
    expect(lineStatus(line({ run: run("running") }), now)).toEqual({ kind: "running", text: "running now" });
    expect(lineStatus(line({ run: run("queued") }), now).kind).toBe("running");
    expect(lineStatus(line({ run: run("waiting") }), now).kind).toBe("needs-you");
    expect(lineStatus(line({ run: run("failed") }), now)).toEqual({ kind: "failed", text: "didn't finish" });
    expect(lineStatus(line({ run: run("cancelled") }), now).kind).toBe("failed");
  });

  it("says a time to come waits on the person before it says how soon", () => {
    expect(lineStatus(line({ needsYou: true }), now).kind).toBe("needs-you");
  });

  it("says how soon only for a time later today", () => {
    expect(lineStatus(line(), now)).toEqual({ kind: "soon", text: "in 11 hr." });
    expect(lineStatus(line({ at: at(7, 30, 3) }), now).kind).toBe("none");
    expect(lineStatus(line({ at: at(9) }), now).kind, "a time already past with no run").toBe("none");
  });
});

describe("a day's name", () => {
  it("leads today with the word, and names the others by weekday and date", () => {
    expect(dayLabel(midnight(2), now)).toBe("Today · Wednesday, December 2");
    expect(dayLabel(midnight(3), now)).toBe("Thursday, Dec 3");
  });
});

describe("Up next, beside the week", () => {
  const event = (over: Partial<Automation> = {}) => ({ kind: "webhook", id: "hook", name: "", botId: "forge", enabled: true, runs: [], ...over }) as unknown as Automation;
  const render = (over: Partial<Parameters<typeof UpNext>[0]> = {}) => renderToStaticMarkup(createElement(UpNext, {
    today: [line(), line({ id: "l2", at: at(7, 30), routineId: "inbox", name: "Morning inbox sort", botId: "scout", run: run("completed"), times: 3 })],
    events: [event()], bots, now, sentence: () => "When your GitHub sends something, Forge files it", onOpen: () => {}, ...over,
  }));

  it("lists today with each bot, how often a repeating routine ran and where each line stands", () => {
    const html = render();
    expect(html).toContain(">Up next</h2>");
    expect(html.match(/data-agenda-line=/g)).toHaveLength(2);
    expect(html).toContain('data-avatar="forge"');
    expect(html).toMatch(/aria-label="3 times"[^>]*>×3</);
    expect(html).toContain('aria-label="Done"');
    expect(html).toContain(">in 11 hr.</span>");
  });

  it("lists the routines that run when something happens under their own heading, by their sentence when they have no name", () => {
    const html = render();
    expect(html).toContain(">Not on a clock</div>");
    expect(html).toMatch(/data-agenda-event="hook"[\s\S]*When your GitHub sends something, Forge files it/);
    expect(render({ events: [event({ name: "Issue triage" })] })).toContain(">Issue triage</span>");
    expect(render({ events: [] })).not.toContain("Not on a clock");
  });

  it("says so when today holds nothing, and always how to add one", () => {
    const html = render({ today: [] });
    expect(html).toContain("Nothing is scheduled for today.");
    expect(html).toContain("Drag a bot from the sidebar onto a time");
  });
});

describe("the phone's agenda", () => {
  const render = (days: Parameters<typeof Agenda>[0]["days"]) => renderToStaticMarkup(createElement(Agenda, { days, bots, now, onOpen: () => {}, onNew: () => {} }));

  it("draws one card a day, with the bot's name under each routine", () => {
    const html = render([{ day: midnight(2), lines: [line()] }, { day: midnight(3), lines: [line({ id: "l3", at: at(7, 30, 3), name: "Morning inbox sort", botId: "scout" }), line({ id: "l4", at: at(23, 0, 3) })] }]);
    expect(html.match(/<section /g)).toHaveLength(2);
    expect(html).toContain('aria-label="Today · Wednesday, December 2"');
    expect(html).toContain('aria-label="Thursday, Dec 3"');
    expect(html).toMatch(/>Morning inbox sort<\/span><span[^>]*>Scout<\/span>/);
    expect(html.match(/data-agenda-line=/g)).toHaveLength(3);
  });

  it("leaves out a day with nothing, today too, when another day has something", () => {
    const html = render([{ day: midnight(2), lines: [] }, { day: midnight(4), lines: [line({ at: at(16, 0, 4) })] }]);
    expect(html.match(/<section /g)).toHaveLength(1);
    expect(html).not.toContain("Today ·");
  });

  it("offers a first routine when the week is empty", () => {
    const html = render([{ day: midnight(2), lines: [] }]);
    expect(html).toContain("Nothing is scheduled this week.");
    expect(html).toContain(">New routine</button>");
    expect(html).not.toContain("<section ");
  });
});
