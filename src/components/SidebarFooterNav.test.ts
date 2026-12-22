import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SidebarDensity, SidebarToolsLayout } from "@/lib/sidebar-preferences";

const fixture = vi.hoisted(() => ({
  advanced: false,
  dispatch: vi.fn(),
  state: {} as Record<string, unknown>,
  toolsLayout: "rows" as SidebarToolsLayout,
  panels: [] as { id: string; name: string; url: string }[],
}));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => fixture.advanced, setAdvancedMode: () => {} }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/sidebar-preferences", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/sidebar-preferences")>(),
  useSidebarToolsLayout: () => fixture.toolsLayout,
}));
vi.mock("@/lib/web-panel-preferences", () => ({ useWebPanels: () => fixture.panels }));
vi.mock("./UpdateIndicator", () => ({ UpdateIndicator: () => null }));
import { SidebarBottomButtons, SidebarFooterNav } from "./SidebarFooterNav";

type Props = { children?: ReactNode; [key: string]: unknown };
function nodes(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const node = child as ReactElement<Props>;
    return [node, ...nodes(node.props.children)];
  });
}
function render(density: SidebarDensity, { toolsLayout = "rows", ...extra }: { collapsed?: boolean; onToggleCollapsed?: () => void; toolsLayout?: SidebarToolsLayout } = {}) {
  fixture.toolsLayout = toolsLayout;
  let tree!: ReturnType<typeof SidebarFooterNav>;
  function Capture() { tree = SidebarFooterNav({ density, onToggleCollapsed: () => {}, ...extra }); return tree; }
  const html = renderToStaticMarkup(createElement(Capture));
  return { html, nodes: nodes(tree) };
}

beforeEach(() => {
  fixture.advanced = false;
  fixture.dispatch.mockReset();
  fixture.state = { activeView: "chat", routines: [{ id: "daily", name: "Daily", botId: "scout", enabled: true }], webhooks: [], bots: [{ id: "scout" }], routineRuns: [], pluginsOpen: false };
  fixture.toolsLayout = "rows";
  fixture.panels = [];
  vi.stubGlobal("window", {});
});
afterEach(() => vi.unstubAllGlobals());

const PANEL = { id: "panel-1", name: "Fleet board", url: "http://127.0.0.1:7841/" };

describe("sidebar footer", () => {
  it.each([false, true])("is empty at full width with nothing pinned: Calendar, Projects and Team are places at the top (advanced: %s)", (advanced) => {
    fixture.advanced = advanced;
    for (const toolsLayout of ["rows", "toolbar"] as const) expect(render("comfortable", { toolsLayout }).html).toBe("");
  });

  it.each([false, true])("holds Apps alone where the sidebar shows pictures only (advanced: %s)", (advanced) => {
    fixture.advanced = advanced;
    const html = render("icons").html;
    expect(html).toContain('aria-label="Apps" title="Apps"');
    expect(html.match(/data-sidebar-nav="/g)).toHaveLength(1);
    expect(html).not.toContain(">Tools<");
  });

  it("never draws the rows the places replaced", () => {
    fixture.advanced = true;
    fixture.panels = [PANEL];
    fixture.state.routineRuns = [{ id: "r", routineId: "daily", status: "failed", scheduledFor: 1 }];
    for (const html of [render("comfortable").html, render("comfortable", { toolsLayout: "toolbar" }).html, render("icons").html]) {
      for (const id of ["automations", "team-map", "projects", "routines", "triggers"]) expect(html).not.toContain(`data-sidebar-nav="${id}"`);
      expect(html).not.toContain("nav-automations");
      expect(html).not.toContain("team-tools");
      expect(html).not.toContain("routines-attention");
      expect(html).not.toContain("section-alert");
    }
  });

  it("keeps only Apps on Simple mode's rail", () => {
    const html = renderToStaticMarkup(createElement(() => SidebarFooterNav({ density: "icons", rail: true })));
    expect(html).toContain('aria-label="Apps" title="Apps"');
    expect(html).toContain('data-tour="tools"');
    expect(html.match(/data-sidebar-nav="/g)).toHaveLength(1);
  });

  it("adds a row per pinned web panel, in Advanced mode only", () => {
    fixture.panels = [PANEL];
    fixture.state = { ...fixture.state, activeView: "web-panel", webPanelId: "panel-1" };
    expect(render("comfortable").html).toBe("");
    fixture.advanced = true;
    const { html, nodes: tree } = render("comfortable");
    expect(html).toContain('data-sidebar-nav="web-panel-panel-1"');
    expect(html).toContain(">Fleet board</span>");
    expect(html).toMatch(/aria-current="page"[^>]*>[\s\S]*Fleet board/);
    const row = tree.find((node) => node.props.id === "web-panel-panel-1" && typeof node.props.onClick === "function")!;
    (row.props.onClick as () => void)();
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "showWebPanel", id: "panel-1" });
  });

  it("puts a pinned panel after Apps where the sidebar shows pictures only", () => {
    fixture.advanced = true;
    fixture.panels = [PANEL];
    const html = render("icons").html;
    expect(html.indexOf('data-sidebar-nav="apps"')).toBeLessThan(html.indexOf('data-sidebar-nav="web-panel-panel-1"'));
    expect(html).toContain('aria-label="Fleet board" title="Fleet board"');
    expect(html).not.toContain(">Fleet board</span>");
  });
});

describe("Tools header over pinned pages", () => {
  beforeEach(() => { fixture.advanced = true; fixture.panels = [PANEL]; });

  it("labels the pinned pages with a Tools header, expanded by default", () => {
    const { html } = render("comfortable");
    expect(html).toContain(">Tools<");
    expect(html).toContain('aria-expanded="true"');
    expect(html.indexOf(">Tools<")).toBeLessThan(html.indexOf('data-sidebar-nav="web-panel-panel-1"'));
  });

  it("keeps the Tools label and hides the rows when collapsed, with no alert mark", () => {
    const { html } = render("comfortable", { collapsed: true });
    expect(html).toContain(">Tools<");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("data-sidebar-nav=");
    expect(html).not.toContain('data-testid="section-alert"');
  });

  it("toggles through the header", () => {
    const onToggleCollapsed = vi.fn();
    const { nodes: tree } = render("comfortable", { onToggleCollapsed });
    const header = tree.find((node) => typeof node.props.onToggle === "function")!;
    (header.props.onToggle as () => void)();
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);
  });

  it("draws no Tools header where the sidebar shows pictures only", () => {
    expect(render("icons").html).not.toContain(">Tools<");
  });

  it("keeps the tools anchor on the header and rows together", () => {
    expect(render("comfortable").html).toContain('<div data-tour="tools">');
    expect(render("comfortable", { collapsed: true }).html).toContain('data-tour="tools"');
  });
});

function renderBottom() {
  let tree!: ReturnType<typeof SidebarBottomButtons>;
  function Capture() { tree = SidebarBottomButtons(); return tree; }
  const html = renderToStaticMarkup(createElement(Capture));
  return { html, nodes: nodes(tree) };
}
describe("the bottom bar beside the profile", () => {
  it.each([false, true])("carries no Apps button, which lives in the account menu (advanced: %s)", (advanced) => {
    fixture.advanced = advanced;
    const { html } = renderBottom();
    expect(html).not.toContain('data-sidebar-nav="automations"');
    expect(html).not.toContain('data-sidebar-nav="team-map"');
    expect(html).not.toContain('data-sidebar-nav="apps"');
  });
});

describe("tools layout", () => {
  beforeEach(() => { fixture.advanced = true; fixture.panels = [PANEL]; });

  it("toolbar shows a pinned panel as an icon button with its name as the label", () => {
    const { html } = render("comfortable", { toolsLayout: "toolbar" });
    expect(html).toContain('class="flex flex-row gap-1"');
    expect(html).not.toContain("flex-col");
    expect(html).toContain('aria-label="Fleet board" title="Fleet board"');
    expect(html).not.toContain(">Fleet board</span>");
  });

  it("toolbar marks the open panel current", () => {
    fixture.state = { ...fixture.state, activeView: "web-panel", webPanelId: "panel-1" };
    expect(render("comfortable", { toolsLayout: "toolbar" }).html).toMatch(/data-sidebar-nav="web-panel-panel-1"[^>]*aria-current="page"/);
  });

  it("icons density ignores the tools layout", () => {
    const rows = render("icons").html;
    expect(render("icons", { toolsLayout: "toolbar" }).html).toBe(rows);
    expect(rows).toContain('class="flex flex-col items-center gap-1"');
  });

  it("rows layout lists names, with no tooltips", () => {
    const unset = render("comfortable").html;
    expect(render("comfortable", { toolsLayout: "rows" }).html).toBe(unset);
    expect(unset).toContain('<nav aria-label="Tools" class="flex flex-col gap-0.5">');
    expect(unset).not.toContain("flex-row");
    expect(unset).toContain(">Fleet board</span>");
    expect(unset).not.toContain('title="Fleet board"');
  });
});
