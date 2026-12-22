import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  state: {} as Record<string, unknown>,
  needYou: false,
  advanced: false,
  projects: { projects: [] as { id: string; huddleGroupId?: string }[], loaded: true, refused: false },
  focusWorkProject: vi.fn(),
}));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/work-projects", () => ({
  useWorkProjects: () => fixture.projects,
  watchWorkProjects: () => () => {},
  focusWorkProject: fixture.focusWorkProject,
}));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced }));
vi.mock("./SidebarFooterNav", () => ({ useAutomationsNeedYou: () => fixture.needYou }));
import { SidebarPlaceRow, SidebarPlaces } from "./SidebarPlaces";

type Props = { children?: ReactNode; [key: string]: unknown };
function rows(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const node = child as ReactElement<Props>;
    return [node, ...rows(node.props.children)];
  });
}
function render(icons = false, onOpened?: () => void) {
  let tree!: ReturnType<typeof SidebarPlaces>;
  function Capture() { tree = SidebarPlaces({ icons, onOpened }); return tree; }
  const html = renderToStaticMarkup(createElement(Capture));
  const press = (place: string) => (rows(tree).find((node) => node.props.place === place)!.props.onClick as () => void)();
  return { html, press };
}
/** The markup of one place's button. */
function button(html: string, place: string): string {
  const at = html.indexOf(`data-sidebar-place="${place}"`);
  expect(at, place).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf("<button", at), html.indexOf("</button>", at));
}

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.focusWorkProject.mockReset();
  fixture.needYou = false;
  fixture.advanced = false;
  fixture.state = { activeView: "chat", bots: [{ id: "a" }, { id: "b" }, { id: "c", hidden: true }], groups: [] };
  fixture.projects = { projects: [{ id: "p1" }, { id: "p2" }, { id: "p3" }], loaded: true, refused: false };
});

describe("sidebar places", () => {
  it("lists Calendar, Projects and Team in that order, as one named group the tour can point at", () => {
    const { html } = render();
    expect(html).toMatch(/^<nav aria-label="Places" data-tour="places" data-sidebar-places="true">/);
    const order = ["calendar", "projects", "team"].map((place) => html.indexOf(`data-sidebar-place="${place}"`));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const label of ["Calendar", "Projects", "Team"]) expect(html).toContain(`>${label}</span>`);
  });

  it("leaves room under the group in Advanced mode, whose section headings bring none", () => {
    expect(render().html).not.toContain("pb-2.5");
    fixture.advanced = true;
    expect(render().html).toMatch(/^<nav[^>]*class="block pb-2.5"/);
    expect(render(true).html).toMatch(/^<nav[^>]*class="contents"/);
  });

  it("counts projects and the bots a person can see", () => {
    const { html } = render();
    expect(button(html, "projects")).toMatch(/data-place-count="true"[^>]*>3</);
    expect(button(html, "team")).toMatch(/data-place-count="true"[^>]*>2</);
    expect(button(html, "calendar")).not.toContain("data-place-count");
  });

  it("shows no count for none", () => {
    fixture.projects.projects = [];
    fixture.state.bots = [];
    expect(render().html).not.toContain("data-place-count");
  });

  it("hides Projects until the list has loaded, and for a session the server refuses", () => {
    fixture.projects.loaded = false;
    expect(render().html).not.toContain('data-sidebar-place="projects"');
    fixture.projects = { ...fixture.projects, loaded: true, refused: true };
    const { html } = render();
    expect(html).not.toContain('data-sidebar-place="projects"');
    expect(html).toContain('data-sidebar-place="calendar"');
    expect(html).toContain('data-sidebar-place="team"');
  });

  it("opens each place, and tells the phone's list it may close", () => {
    const onOpened = vi.fn();
    const { press } = render(false, onOpened);
    press("calendar");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "showRoutines", view: "calendar" });
    press("team");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "showTeamMap" });
    press("projects");
    expect(fixture.focusWorkProject, "the list of projects, not the one last opened").toHaveBeenLastCalledWith(null);
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "showProjects" });
    expect(onOpened).toHaveBeenCalledTimes(3);
  });

  it("marks only the open place selected", () => {
    const selected = () => { const { html } = render(); return ["calendar", "projects", "team"].filter((place) => button(html, place).includes('aria-pressed="true"')); };
    expect(selected()).toEqual([]);
    fixture.state.activeView = "routines";
    expect(selected()).toEqual(["calendar"]);
    expect(button(render().html, "calendar")).toContain('aria-current="page"');
    fixture.state.activeView = "team-map";
    expect(selected()).toEqual(["team"]);
    fixture.state.activeView = "projects";
    expect(selected()).toEqual(["projects"]);
  });

  it("puts a red dot on Calendar for a failed run nobody has seen, and says so in its name", () => {
    expect(render().html).not.toContain("routines-attention");
    fixture.needYou = true;
    const { html } = render();
    const calendar = button(html, "calendar");
    expect(calendar).toMatch(/data-place-dot="danger" data-testid="routines-attention"/);
    expect(calendar).toContain('aria-label="Calendar · a routine needs you"');
    expect(html.match(/data-place-dot=/g)).toHaveLength(1);
  });

  it("marks Projects when a project's Huddle has something unread, since group chats are off the list", () => {
    fixture.projects.projects = [{ id: "p1", huddleGroupId: "g1" }, { id: "p2" }];
    fixture.state.groups = [{ id: "g1", unread: false }, { id: "g2", unread: true }];
    expect(button(render().html, "projects"), "an unread group chat that is no project's Huddle").not.toContain("data-place-dot");
    fixture.state.groups = [{ id: "g1", unread: true }];
    expect(button(render().html, "projects")).toContain('data-place-dot="unread"');
    expect(button(render(true).html, "projects"), "on the picture too").toContain('data-place-dot="unread"');
  });

  it("carries the guided tour's anchors", () => {
    const { html } = render();
    expect(button(html, "calendar")).toContain('data-tour="nav-automations"');
    expect(button(html, "team")).toContain('data-tour="team-tools"');
  });

  it("draws pictures with tooltips, and keeps the dot, where the sidebar shows pictures only", () => {
    fixture.needYou = true;
    const { html } = render(true);
    for (const label of ["Projects", "Team"]) {
      expect(html).toContain(`aria-label="${label}" title="${label}"`);
      expect(html).not.toContain(`>${label}</span>`);
    }
    expect(html).not.toContain("data-place-count");
    expect(button(html, "calendar")).toContain('data-testid="routines-attention"');
    expect(button(html, "calendar")).toContain('data-tour="nav-automations"');
  });
});

describe("one place row", () => {
  const row = (extra: Partial<Parameters<typeof SidebarPlaceRow>[0]>) => renderToStaticMarkup(createElement(SidebarPlaceRow, {
    place: "inbox", label: "Inbox", icon: () => null, active: false, icons: false, onClick: () => {}, ...extra,
  }));

  it("shows what waits on the person in place of the plain count", () => {
    const html = row({ count: "9", alert: "2" });
    expect(html).toMatch(/data-place-alert="true" data-inbox-count=""[^>]*>2</);
    expect(html).not.toContain("data-place-count");
  });

  it("keeps the waiting number on the picture where the sidebar shows pictures only", () => {
    const html = row({ icons: true, alert: "2", dot: "success" });
    expect(html).toMatch(/data-place-alert="true" data-inbox-count=""[^>]*>2</);
    expect(html).toContain('data-place-dot="success"');
  });

  it("passes its extra attributes to the button", () => {
    expect(row({ data: { "data-sidebar-inbox": "", "data-inbox-running": 2 } })).toMatch(/data-sidebar-inbox="" data-inbox-running="2"/);
  });
});
