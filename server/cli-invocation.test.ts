import { describe, expect, it } from "vitest";

import { cliCommand, cliPrefix } from "./cli-invocation.ts";

describe("cliPrefix", () => {
  it("prints commands the way the CLI was started", () => {
    expect(cliPrefix({}, "/home/me/.npm/_npx/1a2b/node_modules/perseva/dist-server/perseva.js")).toBe("npx perseva");
    expect(cliPrefix({ npm_command: "exec" }, "/repo/node_modules/vitest/vitest.mjs"), "another tool run by npx").toBe("perseva");
    expect(cliPrefix({ npm_lifecycle_event: "omb" }, "/repo/server/perseva.ts")).toBe("pnpm omb");
    expect(cliPrefix({ OMB_CLI_PREFIX: "docker compose exec omb perseva" }, "/app/dist-server/perseva.js")).toBe("docker compose exec omb perseva");
    expect(cliPrefix({}, "/usr/lib/node_modules/perseva/dist-server/perseva.js")).toBe("perseva");
    expect(cliCommand("pair", {}, "C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\9\\node_modules\\perseva\\x.js")).toBe("npx perseva pair");
  });
});
