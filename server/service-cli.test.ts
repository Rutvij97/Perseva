import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runServiceCommand, serviceServeArgs } from "./service-cli.ts";
import { removeTempDir } from "./testing/cleanup.ts";

describe("perseva service", () => {
  let dir: string;
  const out: string[] = [];
  const err: string[] = [];
  const io = { log: (l: string) => out.push(l), error: (l: string) => err.push(l) };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "psv-service-"));
    out.length = 0;
    err.length = 0;
  });
  afterEach(() => removeTempDir(dir));

  it("repeats the serve options the person gave, --public-url and --lan included", () => {
    expect(serviceServeArgs({ port: 8799, dataDir: "/d", domain: "a.example.com", tailscale: true, label: "x" })).toEqual(["--port", "8799", "--data-dir", "/d", "--domain", "a.example.com", "--label", "x"]);
    expect(serviceServeArgs({ port: 1, dataDir: "/d", tailscale: true })).toEqual(["--port", "1", "--data-dir", "/d", "--tailscale"]);
    expect(serviceServeArgs({ port: 1, dataDir: "/d", publicUrl: "https://perseva.example.com", lan: true })).toEqual(["--port", "1", "--data-dir", "/d", "--public-url", "https://perseva.example.com", "--lan"]);
  });

  it("writes the unit next to the data and prints how to install it; under npx, runs a copy kept beside the data", () => {
    const code = runServiceCommand({ action: "install", dataDir: dir, port: 8799, domain: "perseva.example.com", script: "/usr/lib/node_modules/perseva/cli.js", node: "/usr/bin/node", platform: "linux", home: "/home/perseva", user: "perseva" }, io);
    expect(code).toBe(0);
    const unit = readFileSync(join(dir, "perseva.service"), "utf8");
    expect(unit).toContain("--domain perseva.example.com");
    expect(unit).toContain("AmbientCapabilities=CAP_NET_BIND_SERVICE");
    expect(out.join("\n")).toContain("sudo systemctl enable --now perseva");
    expect(out.join("\n")).toContain("no setcap is needed");
    expect(readFileSync(join(dir, "perseva.service"), "utf8")).toContain("User=perseva");
    const other = join(dir, "other");
    expect(runServiceCommand({ action: "install", dataDir: other, port: 8799, script: "/usr/lib/node_modules/perseva/cli.js", node: "/usr/bin/node", platform: "linux", home: "/home/x", user: "someone-who-is-not-running-this-test" }, io)).toBe(0);
    expect(readFileSync(join(other, "perseva.service"), "utf8")).not.toContain("XDG_RUNTIME_DIR");
    const own = join(dir, "own");
    expect(runServiceCommand({ action: "install", dataDir: own, port: 8799, script: "/usr/lib/node_modules/perseva/cli.js", node: "/opt/n/bin/node", platform: "linux", home: "/home/perseva", user: "perseva", uid: 1001, env: { PATH: "/opt/p/npm/bin:/usr/bin" } }, io)).toBe(0);
    const ownUnit = readFileSync(join(own, "perseva.service"), "utf8");
    expect(ownUnit).toContain("Environment=PATH=/opt/n/bin:/opt/p/npm/bin:/usr/bin");
    expect(ownUnit).toContain("Environment=XDG_RUNTIME_DIR=/run/user/1001");

    out.length = 0;
    const npx = { action: "install" as const, dataDir: join(dir, "x"), port: 8799, publicUrl: "https://perseva.example.com", script: "/home/perseva/.npm/_npx/deadbeef/node_modules/perseva/dist-server/perseva.js", node: "/usr/bin/node", platform: "linux" as const, home: "/home/perseva", user: "perseva" };
    const installs: string[] = [];
    expect(runServiceCommand({ ...npx, installCopy: (prefix) => { installs.push(prefix); return false; } }, io)).toBe(1);
    expect(err.join("\n")).toContain(`npm install --prefix ${join(dir, "x", "app", "latest")} perseva@latest`);
    expect(existsSync(join(dir, "x", "perseva.service"))).toBe(false);
    expect(runServiceCommand({ ...npx, installCopy: (prefix) => { installs.push(prefix); return true; }, exists: () => true }, io)).toBe(0);
    const pinned = readFileSync(join(dir, "x", "perseva.service"), "utf8");
    const script = join(dir, "x", "app", "latest", "node_modules", "perseva", "dist-server", "perseva.js");
    expect(pinned).toContain(`ExecStart=/usr/bin/node ${/[\s"\\]/.test(script) ? `"${script.replace(/[\\"]/g, "\\$&")}"` : script} serve`);
    expect(pinned).toContain("--public-url https://perseva.example.com");
    expect(pinned).not.toContain("--no-pair");
    expect(pinned).toContain('Environment="PSV_CLI_PREFIX=npx perseva"');
    expect(installs).toEqual([join(dir, "x", "app", "latest"), join(dir, "x", "app", "latest")]);
  });

  it("writes a launchd agent on macOS and explains uninstall on both", () => {
    expect(runServiceCommand({ action: "install", dataDir: dir, port: 8799, tailscale: true, script: "/opt/homebrew/lib/node_modules/perseva/cli.js", node: "/opt/homebrew/bin/node", platform: "darwin", home: "/Users/perseva" }, io)).toBe(0);
    expect(readFileSync(join(dir, "com.perseva.serve.plist"), "utf8")).toContain("<string>--tailscale</string>");
    expect(out.join("\n")).toContain("launchctl bootstrap");
    out.length = 0;
    expect(runServiceCommand({ action: "uninstall", dataDir: dir, port: 8799, script: "/x", node: "/n", platform: "linux" }, io)).toBe(0);
    expect(out.join("\n")).toContain("sudo systemctl disable --now perseva");
    expect(runServiceCommand({ action: "install", dataDir: dir, port: 8799, script: "/x", node: "/n", platform: "win32" }, io)).toBe(1);
  });

  it("--sentinel writes the scan's own schedule into its own folder, not the data dir, and only prints how to install it", () => {
    const sentinelOut = join(dir, "sentinel-state");
    const dataDir = join(dir, "data");
    const base = { action: "install" as const, dataDir, port: 8799, sentinel: true, sentinelOut, script: "/usr/lib/node_modules/perseva/cli.js", node: "/usr/bin/node", exists: () => false };
    expect(runServiceCommand({ ...base, platform: "darwin", home: "/Users/perseva" }, io)).toBe(0);
    const plist = readFileSync(join(sentinelOut, "com.perseva.sentinel.plist"), "utf8");
    expect(plist).toContain("<string>sentinel</string>");
    expect(plist).toContain("<string>/usr/bin/node</string>");
    expect(plist).not.toContain("ELECTRON_RUN_AS_NODE");
    expect(plist).toContain(`<string>${sentinelOut}</string>`);
    expect(out.join("\n")).toContain("perseva sentinel --check-install");
    expect(existsSync(dataDir)).toBe(false);
    expect(out.join("\n")).toContain("launchctl bootstrap gui/$(id -u) /Users/perseva/Library/LaunchAgents/com.perseva.sentinel.plist");
    expect(out.join("\n")).toContain(`issues: ${join(sentinelOut, "issues.jsonl")}`);

    out.length = 0;
    expect(runServiceCommand({ ...base, platform: "linux", home: "/home/perseva" }, io)).toBe(0);
    expect(readFileSync(join(sentinelOut, "perseva-sentinel.service"), "utf8")).toContain("sentinel --once --data-dir");
    expect(readFileSync(join(sentinelOut, "perseva-sentinel.timer"), "utf8")).toContain("OnUnitActiveSec=120s");
    expect(out.join("\n")).toContain("systemctl --user enable --now perseva-sentinel.timer");
    expect(existsSync(dataDir)).toBe(false);

    out.length = 0;
    expect(runServiceCommand({ ...base, action: "uninstall", platform: "linux", home: "/home/perseva" }, io)).toBe(0);
    expect(out.join("\n")).toContain("systemctl --user disable --now perseva-sentinel.timer");

    // Windows gets a schtasks line, with the platform's own folder as --out
    expect(runServiceCommand({ ...base, sentinelOut: undefined, platform: "win32", dataDir: "C:\\Users\\perseva\\.perseva", home: "C:\\Users\\perseva", env: {} }, io)).toBe(1);
    expect(err.join("\n")).toContain('schtasks /Create /SC MINUTE /MO 2 /TN "Perseva Sentinel" /TR "\\"/usr/bin/node\\" \\"/usr/lib/node_modules/perseva/cli.js\\" \\"sentinel\\"');
    expect(err.join("\n")).toContain("\\\"--out\\\" \\\"C:\\Users\\perseva\\AppData\\Local\\perseva-sentinel\\\"");
  });

  // Simulates a Linux install with the host's paths; on Windows those are backslash paths no Linux unit has.
  it.skipIf(process.platform === "win32")("--sentinel refuses an output folder the scan itself would refuse, before writing anything", () => {
    const dataDir = join(dir, "data");
    mkdirSync(dataDir);
    const base = { action: "install" as const, dataDir, port: 8799, sentinel: true, script: "/usr/lib/node_modules/perseva/cli.js", node: "/usr/bin/node", exists: () => false };
    // XDG_STATE_HOME pointing into the data dir makes the default land there
    expect(runServiceCommand({ ...base, platform: "linux", home: join(dir, "home"), env: { XDG_STATE_HOME: join(dataDir, "state") } }, io)).toBe(1);
    expect(err.join("\n")).toContain("refusing to write issues inside the data dir");
    expect(existsSync(join(dataDir, "state"))).toBe(false);
    // a path no unit file can hold
    err.length = 0;
    expect(runServiceCommand({ ...base, platform: "linux", home: join(dir, "home"), sentinelOut: join(dir, "out"), dataDir: `${dataDir}\nExecStartPre=/bin/true` }, io)).toBe(1);
    expect(err.join("\n")).toContain("line break or NUL");
    expect(existsSync(join(dir, "out"))).toBe(false);
  });

  it("--sentinel prefers the installed app's own CLI over a checkout, which an update or Node upgrade would strand", () => {
    const sentinelOut = join(dir, "sentinel-state");
    const app = "/Applications/Perseva.app/Contents";
    const checkout = { action: "install" as const, dataDir: join(dir, "data"), port: 8799, sentinel: true, sentinelOut, script: "/src/Perseva/server/perseva.ts", node: "/home/perseva/.nvm/versions/node/v24.0.0/bin/node", platform: "darwin" as const, home: "/Users/perseva" };
    expect(runServiceCommand({ ...checkout, exists: (path) => path.startsWith(app), hasSentinel: () => true }, io)).toBe(0);
    const plist = readFileSync(join(sentinelOut, "com.perseva.sentinel.plist"), "utf8");
    expect(plist).toContain(`<string>${app}/MacOS/Perseva</string>`);
    expect(plist).toContain(`<string>${app}/Resources/server/perseva.js</string>`);
    expect(plist).toContain("<key>ELECTRON_RUN_AS_NODE</key>");
    expect(plist).not.toContain("perseva.ts");
    expect(out.join("\n")).toContain("runs the desktop app's own CLI");

    // an installed app from before Sentinel, or none: the checkout it was run
    // from, with a warning that it can move
    out.length = 0;
    expect(runServiceCommand({ ...checkout, exists: (path) => path.startsWith(app), hasSentinel: () => false }, io)).toBe(0);
    expect(readFileSync(join(sentinelOut, "com.perseva.sentinel.plist"), "utf8")).not.toContain("ELECTRON_RUN_AS_NODE");
    out.length = 0;
    expect(runServiceCommand({ ...checkout, exists: () => false }, io)).toBe(0);
    expect(readFileSync(join(sentinelOut, "com.perseva.sentinel.plist"), "utf8")).toContain("<string>--experimental-strip-types</string>");
    expect(out.join("\n")).toContain("if either moves (a new checkout, a Node upgrade), run this again");
  });
});
