// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { OUTLINE_LINE_CHARS, renderOutline, type OutlineDeps } from "./outline.ts";
import type { SnapshotItem } from "./snapshot.ts";

let nodes = 0;
type Made = Partial<Omit<SnapshotItem, "children" | "properties">> & { children?: SnapshotItem[]; properties?: Record<string, unknown> };
const node = (role: string, name = "", made: Made = {}): SnapshotItem => ({
  role, name, value: "", backendNodeId: ++nodes, frameId: "main", session: {} as never, pointer: false, sensitive: false,
  ...made, children: made.children ?? [], properties: new Map(Object.entries(made.properties ?? {})),
});
const text = (words: string) => node("StaticText", words);
const link = (label: string, url = "https://shop.example/page") => node("link", label, { children: [text(label)], properties: { url } });

const CONTROLS = new Set(["link", "button", "textbox", "checkbox", "radio", "combobox"]);
const VALUED = new Set(["textbox", "combobox"]);
function deps(here = "shop.example"): OutlineDeps & { refs: Map<number, string> } {
  const refs = new Map<number, string>();
  const control = (item: SnapshotItem) => CONTROLS.has(item.role);
  const interactive = (item: SnapshotItem) => control(item) || (item.pointer && item.role !== "StaticText");
  return {
    refs,
    role: (item) => (item.role === "StaticText" ? "text" : item.role),
    interactive,
    control,
    ref: (item) => { if (!interactive(item) || item.backendNodeId === null) return null; if (!refs.has(item.backendNodeId)) refs.set(item.backendNodeId, `e${refs.size + 1}`); return refs.get(item.backendNodeId)!; },
    states: (item) => (item.properties.get("checked") === true ? " [checked]" : item.properties.get("disabled") === true ? " [disabled]" : ""),
    value: (item) => (VALUED.has(item.role) && item.value ? `[value=${JSON.stringify(item.value)}]` : ""),
    valued: (role) => VALUED.has(role),
    leavesFor: (item) => { const url = item.properties.get("url"); const host = typeof url === "string" ? new URL(url).hostname : null; return host && host !== here ? host : null; },
  };
}
const outline = (items: SnapshotItem[], max = 5000) => renderOutline(items, deps(), max);

describe("the page as an outline", () => {
  it("writes a row of the page on one line, each thing to act on as [label](ref), with none of the table around it", () => {
    const row = node("row", "", { children: [
      node("cell", "1.", { children: [text("1.")] }),
      node("cell", "", { children: [link("A new kind of glass", "https://news.example/glass"), text("("), link("news.example"), text(")")] }),
    ] });
    const page = node("LayoutTable", "", { children: [node("LayoutTableRow", "", { children: [node("LayoutTableCell", "all of it again", { children: [node("table", "", { children: [row] })] })] })] });
    expect(outline([page]).lines).toEqual(["1. [A new kind of glass](e1 → news.example) ( [news.example](e2) )"]);
  });

  it("says where a link leaves the site for, and nothing about one that stays", () => {
    const { lines } = outline([node("paragraph", "", { children: [link("Pricing"), link("Docs", "https://docs.other.example/x")] })]);
    expect(lines).toEqual(["[Pricing](e1) [Docs](e2 → docs.other.example)"]);
  });

  it("names a control's kind, its state and its value, and a link by its words alone", () => {
    const form = node("form", "Order", { children: [
      node("LabelText", "", { children: [text("Name"), node("textbox", "Name", { value: "Ada" })] }),
      node("generic", "", { children: [node("checkbox", "Gift wrap", { properties: { checked: true } }), node("button", "Send", { properties: { disabled: true }, children: [text("Send")] })] }),
    ] });
    expect(outline([form]).lines).toEqual([
      'form "Order":',
      ' Name [textbox "Name" [value="Ada"]](e1)',
      ' [checkbox "Gift wrap" [checked]](e2) [button "Send" [disabled]](e3)',
    ]);
  });

  it("writes headings as headings and names the parts of the page a reader is inside of", () => {
    const page = [
      node("banner", "", { children: [node("navigation", "Main", { children: [link("Home"), link("About")] })] }),
      node("main", "", { children: [node("heading", "Glass", { properties: { level: 1 }, children: [text("Glass")] }), node("paragraph", "", { children: [text("Glass is an amorphous solid.")] }),
        node("heading", "History", { properties: { level: 2 }, children: [text("History")] })] }),
    ];
    expect(outline(page).lines).toEqual(["banner:", ' navigation "Main":', "  [Home](e1) [About](e2)", "main:", " # Glass", " Glass is an amorphous solid.", " ## History"]);
  });

  it("gives a clickable card with controls inside it lines of its own, and never loses a control", () => {
    const card = node("generic", "Plan", { pointer: true, children: [node("heading", "Pro", { properties: { level: 3 }, children: [text("Pro")] }), node("button", "Choose", { children: [text("Choose")] })] });
    const made = deps();
    const { lines } = renderOutline([card], made, 100);
    expect(lines).toEqual(['[clickable "Plan"](e1):', " ### Pro", ' [button "Choose"](e2)']);
    expect(made.refs.size).toBe(2);
  });

  it("does not take the pointer over a link's own words for a second control", () => {
    const words = node("StaticText", "Read more", { pointer: true });
    expect(outline([node("paragraph", "", { children: [node("link", "Read more", { children: [words], properties: { url: "https://shop.example/more" } })] })]).lines).toEqual(["[Read more](e1)"]);
  });

  it("keeps pictures only when they say something, drops marks that carry nothing, and never repeats a line", () => {
    const page = [node("paragraph", "", { children: [node("image", ""), node("image", "A red kiln"), node("ListMarker", "• "), text("Fired at 1500 degrees")] }), node("paragraph", "", { children: [text("Same")] }), node("paragraph", "", { children: [text("Same")] })];
    expect(outline(page).lines).toEqual(["![A red kiln] Fired at 1500 degrees", "Same"]);
  });

  it("breaks a row too long for one line into its cells, and shortens one long run of prose", () => {
    const cell = (n: number) => node("cell", "", { children: [text(`${"word ".repeat(40)}${n}`)] });
    const long = outline([node("row", "", { children: [cell(1), cell(2), cell(3)] })]).lines;
    expect(long).toHaveLength(3);
    const prose = outline([node("paragraph", "", { children: [text("x".repeat(3000))] })]).lines;
    expect(prose).toHaveLength(1);
    expect(prose[0]!.length).toBe(OUTLINE_LINE_CHARS * 2);
    expect(prose[0]!.endsWith("…")).toBe(true);
  });

  it("says a frame could not be read, and stops at its line limit saying so", () => {
    const frame = node("Iframe", "Payment", { unreadableFrame: "blocked by the page" });
    expect(renderOutline([frame], { ...deps(), role: () => "iframe" }, 100).lines).toEqual(['iframe "Payment": (not readable: blocked by the page)']);
    const many = Array.from({ length: 50 }, (_, n) => node("paragraph", "", { children: [text(`line ${n}`)] }));
    const cut = outline(many, 10);
    expect(cut.lines).toHaveLength(10);
    expect(cut.truncated).toBe(true);
    expect(outline(many, 100).truncated).toBe(false);
  });

  it("is several times smaller than a tree of the same page", () => {
    const story = (n: number) => node("row", "", { children: [node("cell", `${n}.`, { children: [text(`${n}.`)] }), node("cell", "", { children: [link(`Story number ${n} with a fair title`, `https://site${n}.example/a/long/address/with/many/parts?id=${n}`)] })] });
    const lines = outline([node("table", "", { children: Array.from({ length: 30 }, (_, n) => story(n + 1)) })]).lines;
    expect(lines).toHaveLength(30);
    expect(lines.join("\n").length).toBeLessThan(2400);
  });
});
