import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { TeamMapSection } from "@/lib/team-map";
import type { Bot } from "@/state/store";

vi.mock("./Avatar", () => ({ BotAvatar: ({ bot }: { bot: Bot }) => createElement("i", { "data-avatar": bot.id }) }));
import { TEAM_VIEWS, TeamAllBots, TeamDepartments } from "./TeamViews";

const bot = (id: string, name: string, extra: Partial<Bot> = {}) => ({ id, name, ...extra }) as Bot;
const sections: TeamMapSection<Bot>[] = [
  { key: "", name: "General", chiefs: [bot("chief", "Perseva", { chiefOfStaff: true })], members: [] },
  { key: "Operations", name: "Operations", chiefs: [], members: [bot("scout", "Scout", { title: "Inbox and calendar" }), bot("ledger", "Ledger", { title: "Finance ops" })] },
  { key: "Empty", name: "Empty", chiefs: [], members: [] },
];
const handlers = () => ({ onOpen: vi.fn(), onInstructions: vi.fn(), onMemory: vi.fn(), onEditTeam: vi.fn(), onDeleteTeam: vi.fn() });
type Props = { children?: ReactNode; [key: string]: unknown };
function nodes(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const node = child as ReactElement<Props>;
    return [node, ...nodes(typeof node.type === "function" ? (node.type as (props: Props) => ReactNode)(node.props) : node.props.children)];
  });
}
const card = (html: string, key: string) => {
  const at = html.indexOf(`data-team-department="${key}"`);
  expect(at, key).toBeGreaterThan(-1);
  return html.slice(at, html.indexOf("</section>", at));
};

describe("the Team page's views", () => {
  it("are Departments, then the map, then All bots", () => {
    expect(TEAM_VIEWS).toEqual(["departments", "map", "all"]);
  });
});

describe("Departments", () => {
  const render = (canManage = true, shown = sections) => renderToStaticMarkup(createElement(TeamDepartments, { sections: shown, canManage, ...handlers() }));

  it("draws a card a department with its name, how many bots and each bot with what it does", () => {
    const html = render();
    expect([...html.matchAll(/data-team-department="([^"]*)"/g)].map((match) => match[1])).toEqual(["", "Operations", "Empty"]);
    const operations = card(html, "Operations");
    expect(operations).toMatch(/>Operations<\/h2><span[^>]*>2</);
    expect(operations).toMatch(/data-team-bot="scout"[\s\S]*>Scout<\/span><span[^>]*>Inbox and calendar</);
    expect(operations.indexOf('data-team-bot="scout"')).toBeLessThan(operations.indexOf('data-team-bot="ledger"'));
    expect(card(html, "")).toMatch(/>Perseva<\/span><span[^>]*>Chief of Staff</);
    expect(card(html, "Empty")).toContain("No bots in this department yet.");
  });

  it("leaves out the card for no department when every bot is in one", () => {
    const html = render(true, [{ key: "", name: "General", chiefs: [], members: [] }, sections[1]!]);
    expect([...html.matchAll(/data-team-department="([^"]*)"/g)].map((match) => match[1])).toEqual(["Operations"]);
  });

  it("gives someone who may manage the team each department's shared instructions, memory and menu", () => {
    const html = render();
    const operations = card(html, "Operations");
    expect(operations).toContain('aria-label="Edit Operations shared instructions"');
    expect(operations).toContain('aria-label="Operations department memory"');
    expect(operations).toContain('aria-label="Manage Operations department"');
    expect(operations).toContain("Rename department");
    expect(operations).toContain("Delete department");
    expect(card(html, ""), "what is no department cannot be renamed or deleted").not.toContain("Rename department");
    expect(card(html, "")).not.toContain("Delete department");
  });

  it("shows anyone else the departments and their bots alone", () => {
    const html = render(false);
    expect(html).toContain('data-team-bot="scout"');
    for (const gone of ["data-team-rules", "data-team-memory", "Manage Operations department", "Rename department"]) expect(html).not.toContain(gone);
  });

  it("opens a bot's chat, a department's instructions and its memory, and hands rename and delete to the page", () => {
    const calls = handlers();
    const tree = nodes(TeamDepartments({ sections, canManage: true, ...calls }));
    const press = (match: (node: ReactElement<Props>) => boolean) => (tree.find(match)!.props.onClick as () => void)();
    press((node) => node.props["data-team-bot"] === "ledger");
    expect(calls.onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "ledger" }));
    press((node) => node.props["aria-label"] === "Edit Operations shared instructions");
    expect(calls.onInstructions).toHaveBeenLastCalledWith("Operations", "Operations");
    press((node) => node.props["aria-label"] === "Operations department memory");
    expect(calls.onMemory).toHaveBeenLastCalledWith("Operations", "Operations");
    const item = (label: string, nth = 0) => tree.filter((node) => node.type === "button" && Children.toArray(node.props.children).includes(label))[nth]!;
    (item("Rename department").props.onClick as () => void)();
    expect(calls.onEditTeam).toHaveBeenLastCalledWith("Operations", true);
    (item("Delete department").props.onClick as () => void)();
    expect(calls.onDeleteTeam).toHaveBeenLastCalledWith("Operations");
  });

  it("says so when there is no bot at all", () => {
    expect(render(true, [{ key: "", name: "General", chiefs: [], members: [] }])).toContain("No bots yet.");
  });
});

describe("All bots", () => {
  it("lists every bot once, chiefs first within a department, with its department at the row's end", () => {
    const html = renderToStaticMarkup(createElement(TeamAllBots, { sections, onOpen: () => {} }));
    expect([...html.matchAll(/data-team-bot="([^"]*)"/g)].map((match) => match[1])).toEqual(["chief", "scout", "ledger"]);
    expect(html).toMatch(/data-team-bot="scout"[\s\S]*?>Operations<\/span>/);
    expect(html.slice(html.indexOf('data-team-bot="chief"'), html.indexOf('data-team-bot="scout"')), "a bot in no department names none").not.toContain("General");
  });

  it("opens the bot pressed, and says so when there are none", () => {
    const onOpen = vi.fn();
    const tree = nodes(TeamAllBots({ sections, onOpen }));
    (tree.find((node) => node.props["data-team-bot"] === "scout")!.props.onClick as () => void)();
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "scout" }));
    expect(renderToStaticMarkup(createElement(TeamAllBots, { sections: [], onOpen }))).toContain("No bots yet.");
  });
});
