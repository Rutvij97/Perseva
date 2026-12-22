import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { PhoneTab } from "@/lib/phone-tabs";
import { PhoneTabBar } from "./PhoneTabBar";

type Props = { children?: ReactNode; [key: string]: unknown };
function nodes(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const node = child as ReactElement<Props>;
    return [node, ...nodes(node.props.children)];
  });
}
const html = (props: Partial<Parameters<typeof PhoneTabBar>[0]> = {}) => renderToStaticMarkup(createElement(PhoneTabBar, { current: "chats", onSelect: () => {}, ...props }));
const button = (markup: string, tab: PhoneTab) => {
  const at = markup.indexOf(`data-phone-tab="${tab}"`);
  expect(at, tab).toBeGreaterThan(-1);
  return markup.slice(markup.lastIndexOf("<button", at), markup.indexOf("</button>", at));
};

describe("the phone's tab bar", () => {
  it("draws five named tabs in a fixed order, on phones only", () => {
    const markup = html();
    expect(markup).toMatch(/^<nav aria-label="Main places" data-phone-tabs="true" class="[^"]*md:hidden/);
    expect([...markup.matchAll(/data-phone-tab="(\w+)"/g)].map((match) => match[1])).toEqual(["chats", "inbox", "calendar", "projects", "you"]);
    for (const label of ["Chats", "Inbox", "Calendar", "Projects", "You"]) expect(markup).toContain(`>${label}</span>`);
  });

  it.each(["chats", "inbox", "calendar", "projects", "you"] as const)("marks only %s current when it is", (current) => {
    const markup = html({ current });
    expect(markup.match(/aria-current="page"/g)).toHaveLength(1);
    expect(button(markup, current)).toContain('aria-current="page"');
    expect(button(markup, current)).toContain("text-accent");
  });

  it("counts what waits in the inbox, in the tab's name too, and stops at 9+", () => {
    expect(html()).not.toContain("data-phone-tab-count");
    const three = button(html({ waiting: 3 }), "inbox");
    expect(three).toMatch(/data-phone-tab-count="true"[^>]*>3</);
    expect(three).toContain('aria-label="Inbox, 3 waiting"');
    expect(button(html({ waiting: 12 }), "inbox")).toMatch(/data-phone-tab-count="true"[^>]*>9\+</);
  });

  it("puts a dot on Calendar when a routine failed, and says so in its name", () => {
    expect(html()).not.toContain("data-phone-tab-dot");
    const calendar = button(html({ calendarAlert: true }), "calendar");
    expect(calendar).toContain("data-phone-tab-dot");
    expect(calendar).toContain('aria-label="Calendar · a routine needs you"');
  });

  it("puts a dot on Projects when a Huddle has something unread", () => {
    expect(button(html(), "projects")).not.toContain("data-phone-tab-dot");
    expect(button(html({ projectsUnread: true }), "projects")).toContain('data-phone-tab-dot="unread"');
  });

  it("leaves out the tabs this server has no page for", () => {
    const markup = html({ hidden: ["projects", "inbox"] });
    expect([...markup.matchAll(/data-phone-tab="(\w+)"/g)].map((match) => match[1])).toEqual(["chats", "calendar", "you"]);
  });

  it("tells the app which tab was pressed", () => {
    const onSelect = vi.fn();
    const tree = PhoneTabBar({ current: "chats", onSelect });
    for (const node of nodes(tree).filter((one) => typeof one.props["data-phone-tab"] === "string")) (node.props.onClick as () => void)();
    expect(onSelect.mock.calls.map(([tab]) => tab)).toEqual(["chats", "inbox", "calendar", "projects", "you"]);
  });
});
