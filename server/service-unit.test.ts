import { describe, expect, it } from "vitest";

import {
  checkSentinelInstall, launchdPlist, sentinelCommand, sentinelLaunchdPlist, sentinelServicePlan, sentinelSystemdService, sentinelSystemdTimer,
  sentinelUnitCommand, serviceCommand, servicePath, servicePlan, shippedSentinelCli, systemdUnit, unstableInstallWarning, type ServiceSpec,
} from "./service-unit.ts";

const spec: ServiceSpec = {
  node: "/usr/bin/node",
  script: "/usr/lib/node_modules/perseva/cli.js",
  serveArgs: ["--port", "8799", "--data-dir", "/home/perseva/.perseva", "--domain", "perseva.example.com", "--no-pair"],
  dataDir: "/home/perseva/.perseva",
  user: "perseva",
  home: "/home/perseva",
  bindsLowPorts: true,
  label: "agentada",
};

describe("service units", () => {
  it("runs the same serve command, with strip-types only for a checkout", () => {
    expect(serviceCommand(spec)).toEqual(["/usr/bin/node", "/usr/lib/node_modules/perseva/cli.js", "serve", ...spec.serveArgs]);
    expect(serviceCommand({ ...spec, script: "/srv/Perseva/server/perseva.ts" })[1]).toBe("--experimental-strip-types");
  });

  it("renders a systemd unit that restarts, runs as the user, and grants low ports only for --domain", () => {
    const unit = systemdUnit(spec);
    expect(unit).toContain("Description=Perseva (agentada)");
    expect(unit).toContain("User=perseva");
    expect(unit).toContain("Environment=OMB_DATA_DIR=/home/perseva/.perseva");
    expect(unit).toContain("ExecStart=/usr/bin/node /usr/lib/node_modules/perseva/cli.js serve --port 8799 --data-dir /home/perseva/.perseva --domain perseva.example.com --no-pair");
    expect(unit).toContain("Restart=always");
    expect(unit).toContain("AmbientCapabilities=CAP_NET_BIND_SERVICE");
    expect(unit).toContain("WantedBy=multi-user.target");
    const local = systemdUnit({ ...spec, bindsLowPorts: false, serveArgs: ["--port", "8799", "--data-dir", "/home/perseva/.perseva"] });
    expect(local).not.toContain("CAP_NET_BIND_SERVICE");
    expect(systemdUnit({ ...spec, dataDir: "/home/perseva/My Data", serveArgs: ["--data-dir", "/home/perseva/My Data"] })).toContain('ExecStart=/usr/bin/node /usr/lib/node_modules/perseva/cli.js serve --data-dir "/home/perseva/My Data"');
  });

  it("gives the service the installer's PATH and the user's runtime folder, so engines and Podman are found", () => {
    expect(servicePath("/opt/perseva/node/bin/node", "/opt/perseva/npm/bin:/usr/bin:relative:/usr/bin:/has space/bin:")).toBe("/opt/perseva/node/bin:/opt/perseva/npm/bin:/usr/bin");
    expect(servicePath("/usr/bin/node", undefined)).toBe("/usr/bin");
    const unit = systemdUnit({ ...spec, path: "/opt/perseva/node/bin:/usr/bin", runtimeDir: "/run/user/1001" });
    expect(unit).toContain("Environment=PATH=/opt/perseva/node/bin:/usr/bin");
    expect(unit).toContain("Environment=XDG_RUNTIME_DIR=/run/user/1001");
    expect(systemdUnit(spec)).not.toContain("XDG_RUNTIME_DIR");
    expect(systemdUnit(spec)).not.toContain("Environment=PATH");
  });

  it("renders a launchd agent that keeps the server alive and logs under the data dir", () => {
    const plist = launchdPlist({ ...spec, home: "/Users/perseva", dataDir: "/Users/perseva/.perseva" });
    expect(plist).toContain("<string>com.perseva.serve</string>");
    expect(plist).toContain("<string>/usr/bin/node</string>");
    expect(plist).toContain("<string>serve</string>");
    expect(plist).toContain("<string>perseva.example.com</string>");
    expect(plist).toContain("<key>KeepAlive</key>");
    expect(plist).toContain("/Users/perseva/.perseva/logs/service.log");
    expect(launchdPlist({ ...spec, serveArgs: ["--label", "a & b <c>"] })).toContain("<string>a &amp; b &lt;c&gt;</string>");
  });

  it("refuses to point a service at an npx cache, and knows where each platform's file goes", () => {
    expect(unstableInstallWarning("/home/perseva/.npm/_npx/abc123/node_modules/perseva/cli.js")).toMatch(/npm install -g perseva/);
    expect(unstableInstallWarning("/usr/lib/node_modules/perseva/cli.js")).toBeNull();
    const linux = servicePlan("linux", "/home/perseva/.perseva");
    expect(linux?.installed).toBe("/etc/systemd/system/perseva.service");
    expect(linux?.activate.join("\n")).toContain("systemctl enable --now perseva");
    const mac = servicePlan("darwin", "/Users/perseva/.perseva", "/Users/perseva");
    expect(mac?.installed).toBe("/Users/perseva/Library/LaunchAgents/com.perseva.serve.plist");
    expect(mac?.activate.join("\n")).toContain("launchctl bootstrap gui/$(id -u)");
    expect(servicePlan("win32", "C:\\x")).toBeNull();
  });

  it("renders Sentinel as a launchd agent on an interval, under its own label, logging outside the data dir", () => {
    const out = "/Users/perseva/Library/Application Support/perseva-sentinel";
    const sentinel = { node: "/usr/bin/node", script: "/usr/lib/node_modules/perseva/cli.js", dataDir: "/Users/perseva/.perseva", home: "/Users/perseva", out };
    expect(sentinelCommand(sentinel)).toEqual(["/usr/bin/node", "/usr/lib/node_modules/perseva/cli.js", "sentinel", "--once", "--data-dir", "/Users/perseva/.perseva", "--out", out]);
    expect(sentinelCommand({ ...sentinel, script: "/srv/Perseva/server/perseva.ts" })[1]).toBe("--experimental-strip-types");
    const plist = sentinelLaunchdPlist(sentinel);
    expect(plist).toContain("<string>com.perseva.sentinel</string>");
    expect(plist).toContain("<key>StartInterval</key>\n\t<integer>120</integer>");
    expect(plist).toContain("<string>sentinel</string>");
    expect(plist).not.toContain("KeepAlive");
    expect(plist).toContain(`<string>${out}/sentinel.log</string>`);
    expect(plist).not.toContain(".perseva/logs");
    const mac = sentinelServicePlan("darwin", out, "/Users/perseva");
    expect(mac?.files).toEqual([{ name: "com.perseva.sentinel.plist", installed: "/Users/perseva/Library/LaunchAgents/com.perseva.sentinel.plist" }]);
    // a path with a space is one argument in the printed commands
    expect(mac?.activate[0]).toBe("mkdir -p /Users/perseva/Library/LaunchAgents && cp '/Users/perseva/Library/Application Support/perseva-sentinel/com.perseva.sentinel.plist' /Users/perseva/Library/LaunchAgents/com.perseva.sentinel.plist");
    expect(mac?.deactivate[0]).toBe("launchctl bootout gui/$(id -u)/com.perseva.sentinel");
  });

  it("renders Sentinel as a systemd user timer, with no root", () => {
    const sentinel = { node: "/usr/bin/node", script: "/usr/lib/node_modules/perseva/cli.js", dataDir: "/home/perseva/My Data", home: "/home/perseva", out: "/home/perseva/.local/state/perseva-sentinel" };
    const unit = sentinelSystemdService(sentinel);
    expect(unit).toContain("Type=oneshot");
    expect(unit).toContain('ExecStart=/usr/bin/node /usr/lib/node_modules/perseva/cli.js sentinel --once --data-dir "/home/perseva/My Data" --out /home/perseva/.local/state/perseva-sentinel');
    expect(unit).not.toContain("User=");
    expect(sentinelSystemdTimer()).toContain("OnUnitActiveSec=120s");
    expect(sentinelSystemdTimer()).toContain("WantedBy=timers.target");
    const linux = sentinelServicePlan("linux", sentinel.out, "/home/perseva");
    expect(linux?.files.map((file) => file.installed)).toEqual(["/home/perseva/.config/systemd/user/perseva-sentinel.service", "/home/perseva/.config/systemd/user/perseva-sentinel.timer"]);
    expect(linux?.activate[0]).toContain("cp /home/perseva/.local/state/perseva-sentinel/perseva-sentinel.service");
    expect(linux?.activate.join("\n")).toContain("systemctl --user enable --now perseva-sentinel.timer");
    expect(linux?.activate.join("\n")).not.toContain("sudo");
    expect(sentinelServicePlan("win32", "C:\\x")).toBeNull();
  });

  it("finds the CLI the installed desktop app ships, and runs it as Node", () => {
    const app = "/Applications/Perseva.app/Contents";
    const present = new Set([`${app}/MacOS/Perseva`, `${app}/Resources/server/perseva.js`]);
    expect(shippedSentinelCli("darwin", "/Users/perseva", (path) => present.has(path))).toEqual({ node: `${app}/MacOS/Perseva`, script: `${app}/Resources/server/perseva.js` });
    const user = "/Users/perseva/Applications/Perseva.app/Contents";
    expect(shippedSentinelCli("darwin", "/Users/perseva", (path) => path.startsWith(user))?.script).toBe(`${user}/Resources/server/perseva.js`);
    expect(shippedSentinelCli("linux", "/home/perseva", (path) => path.startsWith("/opt/Perseva/"))).toEqual({ node: "/opt/Perseva/perseva", script: "/opt/Perseva/resources/server/perseva.js" });
    // an app with its script missing, or one released before Sentinel, is no CLI for it
    expect(shippedSentinelCli("darwin", "/Users/perseva", (path) => path.endsWith("MacOS/Perseva"))).toBeNull();
    expect(shippedSentinelCli("darwin", "/Users/perseva", (path) => present.has(path), () => false)).toBeNull();
    expect(shippedSentinelCli("win32", "C:\\Users\\perseva", () => true)).toBeNull();

    const spec = { node: `${app}/MacOS/Perseva`, script: `${app}/Resources/server/perseva.js`, dataDir: "/Users/perseva/.perseva", home: "/Users/perseva", out: "/tmp/s", electronRunAsNode: true };
    expect(sentinelLaunchdPlist(spec)).toContain("<key>ELECTRON_RUN_AS_NODE</key>\n\t\t<string>1</string>");
    expect(sentinelSystemdService(spec)).toContain("Environment=ELECTRON_RUN_AS_NODE=1");
    expect(sentinelLaunchdPlist({ ...spec, electronRunAsNode: false })).not.toContain("ELECTRON_RUN_AS_NODE");
  });

  it("keeps every path one quoted value in the systemd unit, and refuses one no unit can hold", () => {
    const spec = { node: "/usr/bin/node", script: "/srv/omb/cli.js", dataDir: "/home/perseva/100% $HOME\\", home: "/home/my perseva", out: "/home/my perseva/.local/state/perseva-sentinel" };
    const unit = sentinelSystemdService(spec);
    expect(unit).toContain('Environment="HOME=/home/my perseva"');
    // % is no specifier, $ no variable, and the trailing backslash no continuation
    expect(unit).toContain('"/home/perseva/100%% $$HOME\\\\"');
    expect(sentinelUnitCommand(unit)).toEqual({ node: "/usr/bin/node", script: "/srv/omb/cli.js" });
    expect(sentinelUnitCommand(sentinelSystemdService({ ...spec, script: "/srv/100% $x/cli.js" }))?.script).toBe("/srv/100% $x/cli.js");
    for (const bad of ["/home/perseva\n[Service]\nExecStartPre=/bin/true", "/home/perseva\r", "/home/\0perseva"]) {
      expect(() => sentinelSystemdService({ ...spec, home: bad })).toThrow(/line break or NUL/);
      expect(() => sentinelLaunchdPlist({ ...spec, dataDir: bad })).toThrow(/line break or NUL/);
    }
  });

  it("reads back what an installed unit runs, and calls it stale when either path is gone", () => {
    const spec = { node: "/opt/node & co/bin/node", script: "/srv/omb/cli.js", dataDir: "/home/perseva/My Data", home: "/home/perseva", out: "/home/perseva/.local/state/perseva-sentinel" };
    expect(sentinelUnitCommand(sentinelLaunchdPlist(spec))).toEqual({ node: "/opt/node & co/bin/node", script: "/srv/omb/cli.js" });
    expect(sentinelUnitCommand(sentinelSystemdService(spec))).toEqual({ node: "/opt/node & co/bin/node", script: "/srv/omb/cli.js" });
    expect(sentinelUnitCommand("[Service]\nType=oneshot\n")).toBeNull();

    const unit = "/home/perseva/.config/systemd/user/perseva-sentinel.service";
    const timer = "/home/perseva/.config/systemd/user/perseva-sentinel.timer";
    const files = new Map([[unit, sentinelSystemdService(spec)]]);
    const fs = (present: string[]) => ({ exists: (path: string) => files.has(path) || present.includes(path), read: (path: string) => files.get(path)! });
    expect(checkSentinelInstall("linux", "/home/perseva", fs([spec.node, spec.script, timer]))).toMatchObject({ status: "ok", unit });
    expect(checkSentinelInstall("linux", "/home/perseva", fs([spec.node, timer]))).toMatchObject({ status: "stale", missing: ["/srv/omb/cli.js"] });
    // the service without its timer never runs
    expect(checkSentinelInstall("linux", "/home/perseva", fs([spec.node, spec.script]))).toMatchObject({ status: "stale", missing: [timer] });
    expect(checkSentinelInstall("darwin", "/Users/perseva", fs([]))).toEqual({ status: "not_installed", unit: "/Users/perseva/Library/LaunchAgents/com.perseva.sentinel.plist" });
    files.set(unit, "garbage");
    expect(checkSentinelInstall("linux", "/home/perseva", fs([]))).toEqual({ status: "unreadable", unit });
    expect(checkSentinelInstall("win32", "C:\\Users\\perseva", fs([]))).toEqual({ status: "unsupported" });
  });
});
