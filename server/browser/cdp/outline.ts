// Copyright (c) 2026 the Perseva authors.
// The page as a model reads it best: one line for each line of the page, the things it can act on written the way a
// link is written in Markdown with the element's ref in place of the address, and none of the layout scaffolding the
// accessibility tree is full of. A page that needs twenty thousand characters as a tree fits in a few thousand here.
import type { SnapshotItem } from "./snapshot.ts";

export const OUTLINE_LINE_CHARS = 360;
const NAME_CHARS = 120;

/** Parts of a page a reader should know they are inside of. */
const SECTIONS = new Set(["navigation", "main", "banner", "contentinfo", "complementary", "search", "form", "dialog", "alertdialog", "region", "article", "menu", "menubar", "tablist", "toolbar", "tree", "listbox", "radiogroup", "table", "grid", "figure"]);
const SKIPPED = new Set(["InlineTextBox", "LineBreak", "ListMarker"]);
const PICTURES = new Set(["image", "img", "Image"]);

export interface OutlineDeps {
  /** A role as the snapshot prints it. */
  role(item: SnapshotItem): string;
  /** Whether the element can be acted on. */
  interactive(item: SnapshotItem): boolean;
  /** Whether the element is a control by its role, not merely something the pointer changes over. */
  control(item: SnapshotItem): boolean;
  /** The element's ref, made on first use; null when it has no node to point at. */
  ref(item: SnapshotItem): string | null;
  /** " [checked]", " [disabled]" and the like, or "". */
  states(item: SnapshotItem): string;
  /** A field's value, masked where it must be, as [value="…"], or "". */
  value(item: SnapshotItem): string;
  /** Whether the role holds a value rather than content. */
  valued(role: string): boolean;
  /** The host a link leaves the page for, or null when it stays on this site. */
  leavesFor(item: SnapshotItem): string | null;
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function renderOutline(items: readonly SnapshotItem[], deps: OutlineDeps, maxLines: number): { lines: string[]; truncated: boolean } {
  const lines: string[] = [];
  let truncated = false;
  const push = (depth: number, text: string) => {
    const line = tidy(text);
    if (!line) return;
    if (lines.length >= maxLines) { truncated = true; return; }
    const whole = `${" ".repeat(depth)}${line}`;
    if (lines.at(-1) !== whole) lines.push(whole);
  };

  // The text inside a link shows the pointer too; only a control of its own inside one means it cannot sit on a line.
  const hasInteractiveInside = (item: SnapshotItem): boolean => item.children.some((child) => deps.control(child) || hasInteractiveInside(child));

  /** An element a person acts on, as [label](ref). */
  const control = (item: SnapshotItem, label: string): string => {
    const role = deps.role(item), ref = deps.ref(item);
    const leaves = role === "link" ? deps.leavesFor(item) : null;
    const said = role === "link" ? cut(label || "link", NAME_CHARS)
      : `${role === "generic" || role === "none" ? "clickable" : role}${label ? ` ${JSON.stringify(cut(label, NAME_CHARS))}` : ""}${deps.states(item)}${deps.value(item) ? ` ${deps.value(item)}` : ""}`;
    return ref ? `[${said}](${ref}${leaves ? ` → ${leaves}` : ""})` : `[${said}]`;
  };

  /** The item on one line, or null when it holds something that needs lines of its own. */
  const inline = (item: SnapshotItem): string | null => {
    if (SKIPPED.has(item.role)) return "";
    if (item.unreadableFrame !== undefined) return null;
    const role = deps.role(item);
    if (item.role === "StaticText") return tidy(item.name);
    if (PICTURES.has(role) && !deps.interactive(item)) return item.name ? `![${cut(item.name, NAME_CHARS)}]` : "";
    if (deps.valued(role)) return control(item, item.name);
    if (deps.interactive(item)) {
      if (hasInteractiveInside(item)) return null;
      const inside = tidy(item.children.map((child) => inline(child) ?? "").join(" "));
      return control(item, item.name || inside.replace(/!\[([^\]]*)\]/g, "$1"));
    }
    if (role === "heading" || SECTIONS.has(role) || role === "iframe") return null;
    const parts: string[] = [];
    for (const child of item.children) {
      const part = inline(child);
      if (part === null) return null;
      if (part) parts.push(part);
    }
    return tidy(parts.join(" "));
  };

  /** Children in order: words, pictures and controls that follow one another share a line; anything larger has its own. */
  const blocks = (children: readonly SnapshotItem[], depth: number): void => {
    let run: string[] = [];
    const flush = () => { if (run.length) push(depth, run.join(" ")); run = []; };
    for (const child of children) {
      const loose = child.role === "StaticText" || PICTURES.has(deps.role(child)) || deps.interactive(child);
      const said = loose ? inline(child) : null;
      if (said === null) { flush(); block(child, depth); continue; }
      if (!said) continue;
      if (run.join(" ").length + said.length > OUTLINE_LINE_CHARS) flush();
      run.push(said);
    }
    flush();
  };

  const block = (item: SnapshotItem, depth: number): void => {
    if (truncated || SKIPPED.has(item.role)) return;
    const role = deps.role(item);
    if (item.unreadableFrame !== undefined) { push(depth, `iframe${item.name ? ` ${JSON.stringify(item.name)}` : ""}: (not readable: ${cut(tidy(item.unreadableFrame), 120)})`); return; }
    if (role === "heading") {
      const level = Number(item.properties.get("level")) || 2;
      const text = tidy(item.children.map((child) => inline(child) ?? "").join(" ")) || item.name;
      push(depth, `${"#".repeat(Math.min(Math.max(level, 1), 4))} ${cut(text, OUTLINE_LINE_CHARS)}`);
      return;
    }
    if (SECTIONS.has(role) || role === "iframe") {
      const named = item.name ? ` ${JSON.stringify(cut(item.name, NAME_CHARS))}` : "";
      // A table or list nobody named is scaffolding; one somebody named is a place.
      const place = named || !["table", "grid", "figure", "region", "article", "form"].includes(role);
      if (place) push(depth, `${role}${named}:`);
      blocks(item.children, place ? depth + 1 : depth);
      return;
    }
    const line = inline(item);
    if (line !== null && (line.length <= OUTLINE_LINE_CHARS || item.children.length <= 1)) { push(depth, cut(line, OUTLINE_LINE_CHARS * 2)); return; }
    if (deps.interactive(item) && hasInteractiveInside(item)) {
      push(depth, `${control(item, item.name)}:`);
      blocks(item.children, depth + 1);
      return;
    }
    blocks(item.children, depth);
  };

  blocks(items, 0);
  return { lines, truncated };
}
