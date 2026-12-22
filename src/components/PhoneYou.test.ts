import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), state: {} as Record<string, unknown> }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/session", () => ({ readSessionState: () => new Promise(() => {}), profileForSession: (profile: unknown) => profile }));
vi.mock("./AboutDialog", () => ({ AboutDialog: () => null }));
import { PhoneYou } from "./PhoneYou";

type Props = { children?: ReactNode; [key: string]: unknown };
function nodes(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap((child) => {
    if (!isValidElement(child)) return [];
    const node = child as ReactElement<Props>;
    return [node, ...nodes(node.props.children)];
  });
}
function render(onLeave = () => {}) {
  let tree!: ReturnType<typeof PhoneYou>;
  function Capture() { tree = PhoneYou({ onLeave }); return tree; }
  const html = renderToStaticMarkup(createElement(Capture));
  const press = (id: string) => (nodes(tree).find((node) => node.props.id === id)!.props.onClick as () => void)();
  return { html, press };
}
const rows = (html: string) => [...html.matchAll(/data-phone-you-row="([\w-]+)"/g)].map((match) => match[1]);

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.state = { config: { profile: { name: "Alex Rivera" } }, bots: [{ id: "a" }, { id: "b" }, { id: "c", hidden: true }] };
  vi.stubGlobal("window", {});
});
afterEach(() => vi.unstubAllGlobals());

describe("the phone's You page", () => {
  it("lists the person, then Team, Apps and Usage, then Settings and About, on phones only", () => {
    const { html } = render();
    expect(html).toMatch(/^<section aria-label="You" data-phone-you="true" class="[^"]*md:hidden/);
    expect(html).toContain(">You</h1>");
    expect(rows(html)).toEqual(["profile", "team", "apps", "usage", "settings", "about"]);
    expect(html).toContain(">Alex Rivera</span>");
    expect(html).toContain(">AR<");
  });

  it("counts the bots a person can see", () => {
    expect(render().html).toContain(">2 bots</span>");
    fixture.state.bots = [{ id: "a" }];
    expect(render().html).toContain(">1 bot</span>");
  });

  it("leaves Usage out when this window shows another computer's app", () => {
    vi.stubGlobal("window", { ogb: { remoteClient: { active: true } } });
    expect(rows(render().html)).toEqual(["profile", "team", "apps", "settings", "about"]);
  });

  it("opens each page, and steps aside only for the team", () => {
    const onLeave = vi.fn();
    const { press } = render(onLeave);
    press("profile");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "general" });
    press("usage");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true, section: "usage" });
    press("settings");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleAppSettings", open: true });
    press("apps");
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: true });
    expect(onLeave).not.toHaveBeenCalled();
    press("team");
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "showTeamMap" });
  });
});
