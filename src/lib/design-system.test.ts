import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "testing" || entry.name === "locales" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") ? [path] : [];
  });
}

const sources = sourceFiles(srcRoot).map((path) => ({ file: relative(srcRoot, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));
const matches = (pattern: RegExp) => (text: string) => text.match(pattern)?.length ?? 0;
const classLists = (text: string) => [...text.matchAll(/"([^"\n]*)"/g)].map((match) => match[1]!.split(/\s+/));
const FILLS = new Set(["bg-control", "bg-raised", "bg-accent", "bg-danger"]);
const CORNERS = new Set(["rounded", "rounded-md", "rounded-lg", "rounded-xl"]);

interface Rule { name: string; instead: string; count: (text: string) => number; allowed: Record<string, number> }

/** `allowed` may shrink, never grow: a new entry needs a reason the shared piece cannot do the job. */
const rules: Rule[] = [
  {
    name: "a hand-made filled button",
    instead: "ui-button",
    count: (text) => classLists(text).filter((names) => names.some((name) => FILLS.has(name)) && names.some((name) => CORNERS.has(name))
      && (names.includes("hover:bg-raised-hover") || names.includes("hover:brightness-110"))).length,
    allowed: {},
  },
  { name: "a floating layer in the side panel's grey", instead: "bg-menu", count: (text) => classLists(text).filter((names) => names.includes("bg-panel") && (names.includes("shadow-menu") || names.includes("shadow-dialog"))).length, allowed: {} },
  { name: "a corner off the scale", instead: "rounded-lg, rounded-xl, rounded-bubble, rounded-sheet", count: matches(/\brounded(?:-[a-z]{1,2})?-\[\d/g), allowed: { "components/ProviderIcons.tsx": 1, "components/bot-panel/DetailsTab.tsx": 1, "components/chat-bubble.ts": 4, "components/inbox/InboxAnswer.tsx": 1, "components/widget/WidgetContent.tsx": 1 } },
  { name: "a text size off the scale", instead: "11, 12, 13, 14, 15, 16, 17, 20, 22 or 28 px", count: matches(/\btext-\[(?!(?:11|12|13|14|15|16|17|20|22|28)px\])[\d.]+px\]/g), allowed: { "components/DesktopViewer.tsx": 1, "components/ProjectsPage.tsx": 1, "components/Reactions.tsx": 1, "components/usage/TraceWaterfall.tsx": 1, "components/widget/widget-style.ts": 5 } },
  { name: "a shadow of its own", instead: "shadow-menu, shadow-dialog", count: matches(/\bshadow-\[/g), allowed: { "components/ComputerNode.tsx": 2, "components/LocalVmWorkspace.tsx": 1, "components/PersevaWelcome.tsx": 1, "components/PinnedCircleThreads.tsx": 4, "components/Sidebar.tsx": 2, "components/composer-simple.ts": 1, "components/onboarding/ChiefIntro.tsx": 1, "components/onboarding/MeetScreen.tsx": 1, "components/onboarding/Spotlight.tsx": 1, "components/widget/WidgetContent.tsx": 1, "components/widget/WidgetControls.tsx": 4, "components/widget/WidgetDayPicker.tsx": 1 } },
  { name: "a transition on every property", instead: "transition-colors or a named list", count: matches(/\btransition-all\b/g), allowed: {} },
  { name: "a disabled fade other than 50%", instead: "disabled:opacity-50", count: matches(/\bdisabled:opacity-(?!50\b)\d+/g), allowed: {} },
  { name: "a fixed colour", instead: "a colour token", count: matches(/\b(?:bg|text|border|ring)-(?:red|green|blue|amber|yellow|orange|emerald|sky|gray|zinc|slate|neutral|rose|purple|violet|indigo|pink|teal|cyan|lime)-\d{2,3}\b/g), allowed: { "components/UpdateIndicator.tsx": 2 } },
  { name: "a hand-made scrim", instead: "DialogScrim", count: matches(/\bfixed inset-0[^"\n]*\bbg-black\//g), allowed: { "components/automations/AutomationsCalendar.tsx": 1 } },
];

describe("the design system", () => {
  for (const rule of rules) {
    it(`has no new use of ${rule.name}`, () => {
      const over = sources.flatMap(({ file, text }) => {
        const found = rule.count(text), allowed = rule.allowed[file] ?? 0;
        return found > allowed ? [`${file}: ${found} (allowed ${allowed})`] : [];
      });
      expect(over, `use ${rule.instead}`).toEqual([]);
    });

    it(`lists no exception that is gone for ${rule.name}`, () => {
      const unused = Object.entries(rule.allowed).filter(([file, allowed]) => rule.count(sources.find((source) => source.file === file)?.text ?? "") < allowed);
      expect(unused).toEqual([]);
    });
  }
});
