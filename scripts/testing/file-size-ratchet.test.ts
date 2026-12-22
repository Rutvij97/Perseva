// Every source file over 1,000 lines is listed here with its line count, and
// a count may only go down: a PR that grows one of these files, or adds a new
// file over 1,000 lines, fails here. A PR that shrinks a file leaves its number
// alone: scripts/tighten-ratchets.mjs lowers the numbers (and drops files under
// 1,000 lines) at each release, so two such PRs never conflict here. The split program
// (server/host/README.md) moves server/index.ts into modules of under 1,500
// lines; nothing new may exceed HARD_CAP, and the files listed above the cap
// are the ones that program takes apart. Tests, fixtures, goldens and
// vendored code are not counted.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const HARD_CAP = 2000;
const LISTED_FROM = 1000;

const LINES: Record<string, number> = {
  "server/index.ts": 16939,
  "src/state/store.tsx": 3277,
  "electron/main.mjs": 3391,
  "server/store.ts": 2288,
  "src/components/Sidebar.tsx": 1682,
  "server/drivers/claude.ts": 2087,
  "server/drivers/acp/core.ts": 1701,
  "server/drivers/codex.ts": 1718,
  "server/routines.ts": 1559,
  "src/components/ComputerPanel.tsx": 1778,
  "src/components/RoutineCalendarPage.tsx": 1571,
  "server/config.ts": 1233,
  "src/components/ChatView.tsx": 1302,
  "server/routine-requests.ts": 1474,
  "src/components/GroupView.tsx": 1218,
  "src/components/LocalComputerSection.tsx": 1440,
  "src/components/CursorAvatar.tsx": 1315,
  "server/skills.ts": 1373,
  "server/composio.ts": 1029,
  "server/vps-computer.ts": 1277,
  "scripts/mcp-server.ts": 1411,
  "server/boat.ts": 1258,
  "server/drivers/pi.ts": 1033,
  "server/plan-usage.ts": 1046,
  "server/container-computer.ts": 1175,
  "src/components/ModelPicker.tsx": 1039,
  "src/components/PhoneSetupFlow.tsx": 1089,
  "server/cli.ts": 1062,
  "server/meetings/meetbot.ts": 1047,
};

function sourceFiles(): string[] {
  const out = execFileSync("git", ["ls-files", "server", "shared", "src", "scripts", "electron", "companion"], { cwd: ROOT, encoding: "utf8" });
  return out.split("\n").filter((file) => /\.(ts|tsx|mjs|cjs)$/.test(file))
    .filter((file) => !file.includes(".test.") && !file.includes("/testing/") && !file.includes("goldens") && !file.startsWith("electron/vendor/"));
}

const count = (file: string) => readFileSync(new URL(file, ROOT), "utf8").split("\n").length - 1;

// A line count can be met by putting several statements on one line, which is worse than the lines it saves. The two
// largest files were laid out one statement to a line; their longest line is
// listed here and may only get shorter.
const LONGEST: Record<string, number> = {
  "server/index.ts": 838,
  "electron/main.mjs": 578,
};
const longest = (file: string) => Math.max(...readFileSync(new URL(file, ROOT), "utf8").split("\n").map((line) => line.length));

describe("source files stay a readable size", () => {
  it("no listed file grows, and no new file over 1,000 lines goes unlisted", () => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const file of sourceFiles()) {
      const lines = count(file);
      const pinned = LINES[file];
      if (pinned !== undefined) {
        seen.add(file);
        if (lines > pinned) problems.push(`${file} grew to ${lines} lines (listed at ${pinned}): move code out, do not add here`);
      } else if (lines > LISTED_FROM) {
        problems.push(lines > HARD_CAP
          ? `${file} is ${lines} lines, over the ${HARD_CAP}-line cap: split it`
          : `${file} is ${lines} lines: a new file over ${LISTED_FROM} lines needs a line here and a reason in the PR`);
      }
    }
    expect(problems, "See server/host/README.md").toEqual([]);
  });

  it("no listed file meets its count by packing statements onto one line", () => {
    const problems = Object.entries(LONGEST).filter(([file, pinned]) => longest(file) > pinned)
      .map(([file, pinned]) => `${file} has a line of ${longest(file)} characters (listed at ${pinned}): one statement to a line`);
    expect(problems).toEqual([]);
  });
});
