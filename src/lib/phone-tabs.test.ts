import { describe, expect, it } from "vitest";

import { PHONE_TABS, phoneTab, type PhoneScreen } from "./phone-tabs";

const screen = (over: Partial<PhoneScreen> = {}): PhoneScreen => ({ you: false, projects: false, inbox: false, calendar: false, list: false, covered: false, ...over });

describe("the phone's tabs", () => {
  it("are five, in the order they are drawn", () => {
    expect(PHONE_TABS).toEqual(["chats", "inbox", "calendar", "projects", "you"]);
  });

  it("puts the bar away inside a chat", () => {
    expect(phoneTab(screen())).toBeNull();
  });

  it("names the place that is open", () => {
    expect(phoneTab(screen({ list: true }))).toBe("chats");
    expect(phoneTab(screen({ inbox: true }))).toBe("inbox");
    expect(phoneTab(screen({ calendar: true }))).toBe("calendar");
    expect(phoneTab(screen({ projects: true }))).toBe("projects");
    expect(phoneTab(screen({ you: true }))).toBe("you");
  });

  it("names what is on top when one place is open over another", () => {
    expect(phoneTab(screen({ list: true, inbox: true }))).toBe("inbox");
    expect(phoneTab(screen({ projects: true, inbox: true })), "the inbox opens over a page").toBe("inbox");
    expect(phoneTab(screen({ list: true, calendar: true }))).toBe("chats");
    expect(phoneTab(screen({ list: true, projects: true }))).toBe("chats");
    expect(phoneTab(screen({ calendar: true, you: true, inbox: true })), "the inbox is drawn over You").toBe("inbox");
    expect(phoneTab(screen({ calendar: true, you: true }))).toBe("you");
  });

  it("puts the bar away under settings or apps, whatever is beneath", () => {
    for (const key of ["you", "projects", "inbox", "calendar", "list"] as const) expect(phoneTab(screen({ [key]: true, covered: true }))).toBeNull();
  });
});
