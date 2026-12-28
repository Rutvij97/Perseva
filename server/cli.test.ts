import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyStartupPreferences, parseArgs, runAccess, runOnboardingCommand, serverEntry, type CliOptions, verifyPhoneEndpoint } from "./cli.ts";
import { browserSignInLines, formatSessions, pairingBlock, qrToString, untilText } from "./cli-pairing.ts";
import { reachableAddresses } from "./lan-address.ts";
import { readAdminActivityRange } from "./admin-activity.ts";
import { SetupCancelled } from "./cli-prompts.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const setup = vi.hoisted(() => ({ runSetup: vi.fn(), isSetupComplete: vi.fn(), readCliStartup: vi.fn(), saveCliStartup: vi.fn() }));
vi.mock("./cli-setup.ts", () => setup);

describe("perseva command line", () => {
  it("parses commands and flags, and explains mistakes", () => {
    const serve = parseArgs(["serve", "--port", "9001", "--data-dir", "/tmp/x", "--label", "cab mini", "--tailscale", "--no-pair"], {});
    // --data-dir is resolved against the platform: C:\tmp\x on Windows.
    expect(serve).toMatchObject({ command: "serve", port: 9001, dataDir: resolve("/tmp/x"), label: "cab mini", tailscale: true, pair: false });
    expect(parseArgs(["pair", "--client", "--public-url", "https://h/"], {})).toMatchObject({ command: "pair", client: true, publicUrl: "https://h" });
    expect(parseArgs(["sessions", "revoke", "abc"], {})).toMatchObject({ command: "sessions", revoke: "abc" });
    expect(parseArgs(["pair", "--client", "--ttl", "24h"], {})).toMatchObject({ command: "pair", client: true, pairTtlMs: 86_400_000 });
    expect(parseArgs(["pair", "--ttl", "2d"], {})).toEqual({ error: "--ttl must be a duration from 1m to 24h, such as 90, 90s, 5m or 2h" });
    expect(parseArgs(["pair", "--ttl", "30s"], {})).toMatchObject({ error: expect.stringContaining("from 1m to 24h") });
    expect(parseArgs(["serve", "--ttl", "1h"], {})).toEqual({ error: 'unknown argument "--ttl"' });
    expect(parseArgs(["fleet", "create", "acme", "--admin", "ada@example.test", "--member", "@acme.test", "--member", "bob@acme.test", "--cap", "40", "--memory", "1G", "--dry-run"], {})).toMatchObject({
      command: "fleet", fleetAction: "create", slug: "acme", admins: ["ada@example.test"], members: ["@acme.test", "bob@acme.test"], cap: 40, memory: "1G", dryRun: true,
    });
    expect(parseArgs(["fleet", "users", "acme", "add", "bob@acme.test", "--chat-only"], {})).toMatchObject({ command: "fleet", fleetAction: "users", slug: "acme", fleetUserAction: "add", email: "bob@acme.test", chatOnly: true });
    expect(parseArgs(["fleet", "delete", "acme", "--yes", "--keep-data"], {})).toMatchObject({ fleetAction: "delete", slug: "acme", yes: true, keepData: true });
    expect(parseArgs(["fleet", "init", "--domain", "AgentAda.cc", "--operator", "perseva"], {})).toMatchObject({ fleetAction: "init", domain: "agentada.cc", operator: "perseva" });
    expect(parseArgs(["fleet", "agent", "--socket", "/run/x.sock", "--group", "perseva"], {})).toMatchObject({ fleetAction: "agent", socket: "/run/x.sock", group: "perseva" });
    expect(parseArgs(["fleet"], {})).toMatchObject({ error: expect.stringContaining("fleet needs one of") });
    expect(parseArgs(["fleet", "create"], {})).toMatchObject({ error: "fleet create needs a workspace name" });
    expect(parseArgs(["fleet", "users", "acme"], {})).toMatchObject({ error: expect.stringContaining("add|remove") });
    expect(parseArgs(["fleet", "create", "acme", "--cap", "-5"], {})).toMatchObject({ error: expect.stringContaining("--cap") });
    expect(parseArgs([], { PSV_PORT: "8123" })).toMatchObject({ command: "start", port: 8123 });
    expect(parseArgs(["--port", "8125", "--no-open", "--local"], {})).toMatchObject({ command: "start", port: 8125, open: false, local: true });
    expect(parseArgs(["--help"], {})).toMatchObject({ command: "help" });
    expect(parseArgs(["-h"], {})).toMatchObject({ command: "help" });
    expect(parseArgs(["--local", "--tailscale"], {})).toHaveProperty("error");
    expect(parseArgs(["dance"], {})).toEqual({ error: 'unknown command "dance"' });
    expect(parseArgs(["serve", "--port"], {})).toEqual({ error: "--port needs a value" });
    expect(parseArgs(["serve", "--port", "70000"], {})).toEqual({ error: "--port must be 1-65535" });
    expect(parseArgs(["pair", "--public-url", "mini.example"], {})).toEqual({ error: "--public-url must start with https:// (or http:// on your own network)" });
    expect(parseArgs(["serve", "--bogus"], {})).toEqual({ error: 'unknown argument "--bogus"' });
    for (const retired of [["serve", "--tunnel"], ["serve", "--relay"], ["login"], ["logout"]]) expect(parseArgs(retired, {}), retired.join(" ")).toHaveProperty("error");
    expect(parseArgs(["setup", "--data-dir", "/tmp/cli-setup"], {})).toMatchObject({ command: "setup", dataDir: resolve("/tmp/cli-setup") });
    expect(parseArgs(["start", "--port", "8125", "--no-pair"], {})).toMatchObject({ command: "start", port: 8125, pair: false });
    expect(parseArgs(["browser", "install", "--with-deps"], {})).toMatchObject({ command: "browser", browserAction: "install", withDeps: true });
    expect(parseArgs(["browser", "status"], {})).toMatchObject({ command: "browser", browserAction: "status" });
    expect(parseArgs(["browser"], {})).toEqual({ error: "browser needs an action: install or status" });
    expect(parseArgs(["access", "add", "her@example.test", "--chat-only"], {})).toMatchObject({ command: "access", accessAction: "add", email: "her@example.test", chatOnly: true });
    expect(parseArgs(["access", "list"], {})).toMatchObject({ command: "access", accessAction: "list" });
    expect(parseArgs(["access"], {})).toEqual({ error: "access needs one of: list, add EMAIL [--chat-only], remove EMAIL" });
    expect(parseArgs(["access", "add"], {})).toEqual({ error: "add needs a value" });
    expect(parseArgs(["service", "install", "--domain", "perseva.example.com", "--port", "8799"], {})).toMatchObject({ command: "service", serviceAction: "install", domain: "perseva.example.com", port: 8799 });
    expect(parseArgs(["service", "uninstall"], {})).toMatchObject({ command: "service", serviceAction: "uninstall" });
    expect(parseArgs(["service", "install", "--sentinel"], {})).toMatchObject({ command: "service", serviceAction: "install", sentinel: true });
    expect(parseArgs(["serve", "--sentinel"], {})).toEqual({ error: expect.stringContaining("--sentinel") });
    expect(parseArgs(["service"], {})).toEqual({ error: expect.stringContaining("service needs one of") });
    expect(parseArgs(["serve", "--domain", "Perseva.Example.com"], {})).toMatchObject({ command: "serve", domain: "perseva.example.com" });
    expect(parseArgs(["serve", "--domain", "localhost"], {})).toEqual({ error: expect.stringContaining("bare hostname") });
    expect(parseArgs(["serve", "--domain", "perseva.example.com", "--tailscale"], {})).toEqual({ error: expect.stringContaining("--domain already gives") });
  });

  it("takes the phone kind non-interactively; --phone alone is a chat-only code for any phone", () => {
    expect(parseArgs(["pair", "--phone", "android"], {})).toMatchObject({ command: "pair", phone: "android" });
    expect(parseArgs(["pair", "--phone", "iOS"], {})).toMatchObject({ phone: "ios" });
    expect(parseArgs(["pair", "--phone"], {})).toMatchObject({ phone: "ios" });
    expect(parseArgs(["pair", "--chat-only"], {})).toMatchObject({ client: true });
    expect(parseArgs(["pair", "--phone", "blackberry"], {})).toEqual({ error: expect.stringContaining("blackberry") });
    expect(parseArgs(["serve", "--phone", "blackberry"], {})).toEqual({ error: expect.stringContaining("ios or android") });
    expect(parseArgs(["devices", "revoke", "a1"], {})).toMatchObject({ command: "sessions", revoke: "a1" });
    expect(parseArgs(["--version"], {})).toMatchObject({ command: "version" });
  });

  it("--public-url takes https, or http on a private network only", () => {
    expect(parseArgs(["serve", "--public-url", "https://perseva.example.com"], {})).toMatchObject({ publicUrl: "https://perseva.example.com" });
    expect(parseArgs(["serve", "--public-url", "http://192.168.1.20:8799"], {})).toMatchObject({ publicUrl: "http://192.168.1.20:8799" });
    expect(parseArgs(["serve", "--public-url", "http://perseva.example.com"], {})).toEqual({ error: expect.stringContaining("plain http isn't encrypted") });
    expect(parseArgs(["serve", "--lan"], {})).toMatchObject({ lan: true });
    expect(parseArgs(["serve", "--lan", "--local"], {})).toEqual({ error: expect.stringContaining("--local") });
  });

  describe("the pairing block", () => {
    const now = Date.parse("2026-11-07T10:00:00");
    const link = "https://mini.example/pair#code=ABCD-EFGH-JKLM";
    const base = { code: "ABCD-EFGH-JKLM", expiresAt: now + 10 * 60_000, chatOnly: false, link, prefix: "npx perseva", now };

    it("shows one code, its link to paste into the desktop app, a QR, and the phone command the way the CLI was started", () => {
      const out = pairingBlock(base);
      expect(out).toMatch(/^Pairing code {3}ABCD-EFGH-JKLM {3}works once, until .+ · everything$/m);
      expect(out).toContain(`Link           ${link}`);
      expect(out).toContain("＋ → Connect to a server, paste the link");
      expect(out).toContain(qrToString(link));
      expect(out).toContain("For a phone that may only chat and approve   npx perseva pair --phone --chat-only");
      expect(out).not.toMatch(/psv_pair_|phone app:|this computer:/);
      expect(pairingBlock({ ...base, chatOnly: true })).toContain("· chat and approvals");
    });

    it("with no way in: no link and no QR, the browser on this machine, and the command that lists the ways in", () => {
      const local = "http://127.0.0.1:8799/pair#code=ABCD-EFGH-JKLM";
      const out = pairingBlock({ ...base, link: null, localLink: local });
      expect(out).toContain("reachable from this machine only");
      expect(out).toContain(`Browser on this machine     ${local}`);
      expect(out).toContain("pick a way in first: npx perseva serve --help");
      expect(out).not.toMatch(/[▀▄█]/);
      expect(pairingBlock({ ...base, link: null, localLink: "http://localhost:8080/pair#code=X", localPlace: "docker" })).toContain("Browser on the Docker host   http://localhost:8080/pair#code=X");
    });

    it("gives an Android phone the app-scheme QR, because its scanner rejects https", () => {
      const invite = `perseva://pair?address=https%3A%2F%2Fmini.example&token=psv_pair_${"a".repeat(43)}&name=mini`;
      const out = pairingBlock({ ...base, chatOnly: true, inviteUrl: invite, phone: "android" });
      expect(out).toContain(qrToString(invite));
      expect(out).not.toContain(qrToString(link));
      expect(out).not.toContain(invite);
      expect(pairingBlock({ ...base, inviteUrl: invite, phone: "ios" })).toContain(qrToString(link));
    });

    it("says until when as a clock time, and tomorrow when a code outlives today", () => {
      expect(untilText(now + 10 * 60_000, now)).not.toMatch(/tomorrow|minutes/);
      expect(untilText(now + 24 * 3_600_000, now)).toMatch(/^tomorrow /);
    });

    it("signs a browser on this computer in during the guided start", () => {
      const local = "http://127.0.0.1:8799/pair#code=ABCD-EFGH-JKLM";
      const guided = browserSignInLines(local, "ABCD-EFGH-JKLM", Date.now() + 60_000);
      expect(guided).toContain(local);
      expect(guided).toContain("ABCD-EFGH-JKLM");
      expect(guided).toContain("perseva pair");
    });
  });

  it("lists sessions as a table with relative last-seen times", () => {
    const now = Date.parse("2026-09-05T12:00:00Z");
    const table = formatSessions([
      { id: "a1", label: "My MacBook", scopes: ["admin", "client"], lastSeenAt: now - 30_000, expiresAt: now + 86_400_000 },
      { id: "b2", label: "", scopes: ["client"], lastSeenAt: now - 3 * 3_600_000, expiresAt: now + 86_400_000 },
    ], now);
    expect(table).toContain("My MacBook");
    expect(table).toContain("(unnamed)");
    expect(table).toMatch(/a1\s+My MacBook\s+admin\s+just now/);
    expect(table).toMatch(/b2\s+\(unnamed\)\s+client\s+3 h ago/);
    expect(table).toContain("devices revoke <id>");
    expect(formatSessions([{ id: "c3", label: "Nightly CI", scopes: ["client"], lastSeenAt: now, expiresAt: now, token: true }], now)).toContain("Nightly CI (token)");
  });

  it("finds the server next to itself: bundled index.js in a package, the TypeScript source in a checkout", () => {
    const checkout = serverEntry(SERVER_DIR);
    expect(checkout.args[0]).toBe("--experimental-strip-types");
    expect(checkout.args[1]).toBe(join(SERVER_DIR, "index.ts"));
    expect(checkout.skillsDir).toBe(join(SERVER_DIR, "..", "skills"));
  });

  it("serve: starts the server, prints the pairing link, and stops on SIGTERM", async () => {
    const home = mkdtempSync(join(tmpdir(), "psv-cli-serve-"));
    const port = await freePortBlock([0, 1]);
    const child = spawn(process.execPath, ["--experimental-strip-types", join(SERVER_DIR, "perseva.ts"), "serve", "--port", String(port), "--data-dir", join(home, "data"), "--label", "cli test", "--public-url", "https://mini.example"], {
      cwd: join(SERVER_DIR, ".."),
      env: { PATH: process.env.PATH ?? "", HOME: home, USERPROFILE: home, PSV_WEBHOOK_PORT: String(port + 1), PSV_BROWSER_CONNECTION: join(home, "browser-connection.json") },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (c) => (out += String(c)));
    child.stderr.on("data", (c) => (out += String(c)));
    try {
      const deadline = Date.now() + 60_000;
      while (!out.includes("Get a pairing code:") && Date.now() < deadline && child.exitCode === null) await new Promise((r) => setTimeout(r, 200));
      expect(out).toContain('server "cli test"');
      expect(out).toMatch(/Reach {4}✗ https:\/\/mini\.example doesn't reach this server/);
      expect(out, "not a terminal: no code goes into a log").not.toMatch(/Pairing code {3}[A-Z2-9]{4}-/);
      expect(out).toContain("Get a pairing code: perseva pair");
      expect(out).not.toContain("Ctrl+C");
      const paired = spawnSync(process.execPath, ["--experimental-strip-types", join(SERVER_DIR, "perseva.ts"), "pair", "--port", String(port)], { cwd: join(SERVER_DIR, ".."), env: { PATH: process.env.PATH ?? "", HOME: home }, encoding: "utf8" });
      expect(paired.stdout).toMatch(/Pairing code {3}[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4} {3}works once, until .+ · everything/);
      expect(paired.stdout).toContain("Link           https://mini.example/pair#code=");
      expect(paired.stdout).toMatch(/[▀▄█]/);
      expect(paired.stdout).toContain("The code works once the address answers.");
      const descriptor: any = await (await fetch(`http://127.0.0.1:${port}/.well-known/perseva/environment`)).json();
      expect(descriptor.label).toBe("cli test");
      const pairing: any = await (await fetch(`http://127.0.0.1:${port}/api/auth/pairing`)).json();
      expect(pairing.pairings.length).toBeGreaterThanOrEqual(1);
    } finally {
      child.kill("SIGTERM");
      await waitForExit(child, { signal: "SIGTERM" });
      await removeTempDir(home);
    }
    let dead = false;
    try {
      await fetch(`http://127.0.0.1:${port}/api/health`);
    } catch {
      dead = true;
    }
    expect(dead).toBe(true);
  }, 90_000);
});

describe("serve --lan", () => {
  it("answers on this network's address, never as the owner to another machine, and links to that address", async () => {
    const lan = reachableAddresses().lan[0];
    const home = mkdtempSync(join(tmpdir(), "psv-cli-lan-"));
    const port = await freePortBlock([0, 1]);
    const child = spawn(process.execPath, ["--experimental-strip-types", join(SERVER_DIR, "perseva.ts"), "serve", "--lan", "--port", String(port), "--data-dir", join(home, "data")], {
      cwd: join(SERVER_DIR, ".."),
      env: { PATH: process.env.PATH ?? "", HOME: home, USERPROFILE: home, PSV_WEBHOOK_PORT: String(port + 1), PSV_BROWSER_CONNECTION: join(home, "browser-connection.json") },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (c) => (out += String(c)));
    child.stderr.on("data", (c) => (out += String(c)));
    try {
      const deadline = Date.now() + 60_000;
      while (!/Get a pairing code:|Pick a way in/.test(out) && Date.now() < deadline && child.exitCode === null) await new Promise((r) => setTimeout(r, 200));
      if (!lan) {
        expect(out).toContain("--lan: this machine has no private network address");
        return;
      }
      expect(out).toContain(`Reach    http://${lan}:${port}   this network only, not encrypted`);
      const spoofed = await fetch(`http://${lan}:${port}/api/bots`, { headers: { host: `127.0.0.1:${port}` } });
      expect(spoofed.status, "a LAN peer that writes a loopback Host is still a stranger").toBe(403);
      const pairing: any = await (await fetch(`http://127.0.0.1:${port}/api/auth/pairing`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json();
      expect(pairing.url).toBe(`http://${lan}:${port}/pair#code=${pairing.code}`);
    } finally {
      child.kill("SIGTERM");
      await waitForExit(child, { signal: "SIGTERM" });
      await removeTempDir(home);
    }
  }, 90_000);
});

describe("terminal onboarding commands", () => {
  const inputTty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  const outputTty = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
  const terminal = (enabled: boolean) => {
    Object.defineProperty(process.stdin, "isTTY", { value: enabled, configurable: true });
    Object.defineProperty(process.stdout, "isTTY", { value: enabled, configurable: true });
  };
  afterEach(() => {
    if (inputTty) Object.defineProperty(process.stdin, "isTTY", inputTty);
    else Reflect.deleteProperty(process.stdin, "isTTY");
    if (outputTty) Object.defineProperty(process.stdout, "isTTY", outputTty);
    else Reflect.deleteProperty(process.stdout, "isTTY");
    vi.unstubAllEnvs();
    vi.resetAllMocks();
  });
  const command = (name: "setup" | "start") => parseArgs([name, "--data-dir", join(process.env.HOME!, "onboarding"), "--port", "18451"], {}) as CliOptions;
  const io = () => ({ log: vi.fn(), error: vi.fn(), ask: vi.fn() });
  const preserveEnv = () => vi.stubEnv("PSV_DATA_DIR", process.env.PSV_DATA_DIR);
  const phoneSetup = vi.fn<NonNullable<NonNullable<Parameters<typeof runOnboardingCommand>[3]>["phoneSetup"]>>();
  const running = vi.fn().mockResolvedValue(false);
  const open = vi.fn().mockResolvedValue(true);
  const flow = { phoneSetup, running, open };
  beforeEach(() => {
    phoneSetup.mockImplementation(async (options) => ({ options }));
    running.mockResolvedValue(false);
    open.mockResolvedValue(true);
  });

  it("runs explicit setup once and explains how to start without launching a server", async () => {
    terminal(true);
    preserveEnv();
    const options = command("setup");
    const output = io();
    const serve = vi.fn();
    setup.runSetup.mockImplementation(async () => {
      expect(process.env.PSV_DATA_DIR).toBe(options.dataDir);
      return true;
    });
    expect(await runOnboardingCommand(options, output, serve, flow)).toBe(0);
    expect(setup.runSetup).toHaveBeenCalledWith({ dataDir: options.dataDir, port: options.port });
    expect(setup.isSetupComplete).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
    expect(output.log).toHaveBeenCalledWith(expect.stringContaining("Start with: perseva"));
    expect(phoneSetup).toHaveBeenCalledOnce();
    expect(setup.saveCliStartup).toHaveBeenCalledWith(options.dataDir, { access: "local" });
  });

  it("starts after first-time setup and passes through the requested serve options", async () => {
    terminal(true);
    preserveEnv();
    const options = command("start");
    setup.isSetupComplete.mockResolvedValue(false);
    setup.runSetup.mockResolvedValue(true);
    const serve = vi.fn().mockResolvedValue(0);
    expect(await runOnboardingCommand(options, io(), serve, flow)).toBe(0);
    expect(setup.runSetup).toHaveBeenCalledOnce();
    expect(serve).toHaveBeenCalledWith({ ...options, guided: true });
  });

  it("uses completed setup without prompting even when start has no terminal", async () => {
    terminal(false);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(true);
    const serve = vi.fn().mockResolvedValue(7);
    expect(await runOnboardingCommand(command("start"), io(), serve, flow)).toBe(7);
    expect(setup.runSetup).not.toHaveBeenCalled();
    expect(serve).toHaveBeenCalledOnce();
  });

  it.each(["setup", "start"] as const)("refuses an unconfigured %s without a terminal", async (name) => {
    terminal(false);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(false);
    const output = io();
    const serve = vi.fn();
    expect(await runOnboardingCommand(command(name), output, serve, flow)).toBe(1);
    expect(setup.runSetup).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
    expect(output.error).toHaveBeenCalledWith(expect.stringContaining("interactive terminal"));
  });

  it.each([false, new SetupCancelled()])("does not start after setup is cancelled (%s)", async (result) => {
    terminal(true);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(false);
    if (result instanceof Error) setup.runSetup.mockRejectedValue(result);
    else setup.runSetup.mockResolvedValue(result);
    const serve = vi.fn();
    expect(await runOnboardingCommand(command("start"), io(), serve, flow)).toBe(130);
    expect(serve).not.toHaveBeenCalled();
  });

  it("persists an explicitly chosen phone route and uses it on later starts without prompts", async () => {
    terminal(true);
    preserveEnv();
    const options = command("start");
    setup.isSetupComplete.mockResolvedValue(true);
    phoneSetup.mockResolvedValue({ options: { ...options, tailscale: true, client: true }, phone: "android" });
    const serve = vi.fn().mockResolvedValue(0);
    await runOnboardingCommand(options, io(), serve, flow);
    expect(setup.saveCliStartup).toHaveBeenCalledWith(options.dataDir, { access: "tailscale", phone: "android" });
    expect(serve).toHaveBeenLastCalledWith(expect.objectContaining({ tailscale: true, phone: "android", guided: true }));
    phoneSetup.mockClear();
    setup.readCliStartup.mockReturnValue({ access: "tailscale", phone: "android" });
    await runOnboardingCommand(options, io(), serve, flow);
    expect(phoneSetup).not.toHaveBeenCalled();
    expect(serve).toHaveBeenLastCalledWith(expect.objectContaining({ tailscale: true, phone: "android" }));
  });

  it("keeps the provider setup but does not start if phone setup is cancelled", async () => {
    terminal(true);
    preserveEnv();
    setup.runSetup.mockResolvedValue(true);
    phoneSetup.mockRejectedValue(new SetupCancelled());
    const serve = vi.fn();
    const output = io();
    expect(await runOnboardingCommand(command("start"), output, serve, flow)).toBe(130);
    expect(serve).not.toHaveBeenCalled();
    expect(setup.saveCliStartup).not.toHaveBeenCalled();
    expect(output.log).toHaveBeenCalledWith(expect.stringContaining("already saved is kept"));
  });

  it("reopens an already-running workspace without setup, pairing, or a second server", async () => {
    terminal(true);
    preserveEnv();
    running.mockResolvedValue(true);
    const serve = vi.fn();
    expect(await runOnboardingCommand(command("start"), io(), serve, flow)).toBe(0);
    expect(open).toHaveBeenCalledWith(18451);
    expect(setup.runSetup).not.toHaveBeenCalled();
    expect(phoneSetup).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
  });

  it("honors --no-pair and --no-open without saving an access choice", async () => {
    terminal(true);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(true);
    const serve = vi.fn().mockResolvedValue(0);
    await runOnboardingCommand({ ...command("start"), pair: false, open: false }, io(), serve, flow);
    expect(phoneSetup).not.toHaveBeenCalled();
    expect(setup.saveCliStartup).not.toHaveBeenCalled();
    expect(serve).toHaveBeenCalledWith(expect.objectContaining({ pair: false, open: false }));
  });

  it("does not claim --local changed an already-running public workspace", async () => {
    terminal(true);
    preserveEnv();
    running.mockResolvedValue(true);
    const output = io();
    const serve = vi.fn();
    expect(await runOnboardingCommand({ ...command("start"), local: true }, output, serve, flow)).toBe(1);
    expect(output.error).toHaveBeenCalledWith(expect.stringContaining("current connection was not changed"));
    expect(open).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
  });

  it("does not persist a credential-bearing explicit URL even when phone setup is skipped", async () => {
    terminal(true);
    preserveEnv();
    setup.isSetupComplete.mockResolvedValue(true);
    const options = { ...command("start"), publicUrl: "https://user:secret@example.com" };
    const serve = vi.fn();
    await expect(runOnboardingCommand(options, io(), serve, flow)).rejects.toThrow("address was not saved");
    expect(setup.saveCliStartup).not.toHaveBeenCalled();
    expect(serve).not.toHaveBeenCalled();
  });
});

describe("saved startup access", () => {
  const options = () => parseArgs([], {}) as CliOptions;
  it("keeps local launches local and supports a one-time local override", () => {
    expect(applyStartupPreferences(options(), { access: "local" })).toMatchObject({ tailscale: false, publicUrl: undefined });
    expect(applyStartupPreferences({ ...options(), local: true }, { access: "tailscale", phone: "ios" })).toMatchObject({ tailscale: false, phone: undefined });
  });
  it("starts locally, with no phone step, from a choice saved for the web address this app no longer offers", () => {
    expect(applyStartupPreferences(options(), { access: "tunnel", phone: "ios" })).toMatchObject({ tailscale: false, publicUrl: undefined, phone: undefined });
  });
  it("explicit route flags take priority over saved settings", () => {
    const started = applyStartupPreferences({ ...options(), tailscale: true }, { access: "public-url", publicUrl: "https://perseva.example.com" });
    expect([started.tailscale, started.publicUrl]).toEqual([true, undefined]);
  });
  it("refuses a saved URL that embeds a credential or points to localhost", () => {
    for (const publicUrl of ["https://localhost", "https://user:secret@example.com", "https://example.com/pair#code=secret"])
      expect(() => applyStartupPreferences(options(), { access: "public-url", publicUrl })).toThrow("not a valid HTTPS origin");
  });
});

describe("phone endpoint identity", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("checks the public endpoint matches this server without sending credentials", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ environmentId: "fixture" }))
      .mockResolvedValueOnce(Response.json({ environmentId: "fixture" }));
    vi.stubGlobal("fetch", fetcher);
    expect(await verifyPhoneEndpoint(18451, "https://perseva.example.com")).toBe(true);
    expect(fetcher.mock.calls[1]![1]).toMatchObject({ redirect: "error" });
    expect(fetcher.mock.calls[1]![1]).not.toHaveProperty("headers");
  });
  it("refuses another server or unreachable origin", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ environmentId: "ours" }))
      .mockResolvedValueOnce(Response.json({ environmentId: "other" })));
    expect(await verifyPhoneEndpoint(18451, "https://perseva.example.com")).toBe(false);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await verifyPhoneEndpoint(18451, "https://perseva.example.com")).toBe(false);
    expect(await verifyPhoneEndpoint(18451, "https://localhost")).toBe(false);
  });
});

const exited = (child: ChildProcess) => (child.exitCode !== null ? Promise.resolve(child.exitCode) : new Promise<number | null>((done) => child.once("exit", (code) => done(code))));

describe("perseva access", () => {
  it("edits the sign-in allow-list in config.json without a running server", async () => {
    const home = mkdtempSync(join(tmpdir(), "psv-cli-access-"));
    const dataDir = join(home, "data");
    const out: string[] = [];
    const err: string[] = [];
    const io = { log: (line: string) => out.push(line), error: (line: string) => err.push(line), ask: async () => "" };
    const base = { command: "access" as const, port: 1, dataDir, tailscale: false, client: false, pair: true, json: false };
    try {
      expect(await runAccess({ ...base, accessAction: "list" }, io)).toBe(0);
      expect(out.at(-1)).toMatch(/pairing codes only/);
      expect(await runAccess({ ...base, accessAction: "add", email: "Her@Example.test" }, io)).toBe(0);
      expect(await runAccess({ ...base, accessAction: "add", email: "@agentada.test", chatOnly: true }, io)).toBe(0);
      expect(await runAccess({ ...base, accessAction: "add", email: "not-an-email" }, io)).toBe(2);
      const saved = JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8"));
      expect(saved.signIn).toEqual({ admins: ["her@example.test"], members: ["@agentada.test"] });
      expect(await runAccess({ ...base, accessAction: "add", email: "her@example.test", chatOnly: true }, io)).toBe(0);
      expect(JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8")).signIn).toEqual({ admins: [], members: ["@agentada.test", "her@example.test"] });
      out.length = 0;
      expect(await runAccess({ ...base, accessAction: "list" }, io)).toBe(0);
      expect(out.join("\n")).toMatch(/@agentada.test\s+chat and approvals/);
      expect(await runAccess({ ...base, accessAction: "remove", email: "her@example.test" }, io)).toBe(0);
      expect(await runAccess({ ...base, accessAction: "remove", email: "her@example.test" }, io)).toBe(1);
      expect(JSON.parse(readFileSync(join(dataDir, "config.json"), "utf8")).signIn).toEqual({ admins: [], members: ["@agentada.test"] });
      const rows = readAdminActivityRange(dataDir, { from: new Date(Date.now() - 600_000), to: new Date(Date.now() + 600_000) });
      expect(rows.map((row) => [row.action, row.actor.kind, row.changed])).toEqual([
        ["people.update", "cli", ["signIn.members"]],
        ["people.update", "cli", ["signIn.admins", "signIn.members"]],
        ["people.update", "cli", ["signIn.members"]],
      ]);
      expect(rows[0]!.after).toEqual({ "signIn.members": ["@agentada.test"] });
    } finally {
      await removeTempDir(home);
    }
  });
});

describe.skipIf(process.platform === "win32")("serve --domain", () => {
  it("runs a managed Caddy for the domain and serves the pairing link there", async () => {
    const home = mkdtempSync(join(tmpdir(), "psv-cli-domain-"));
    const dataDir = join(home, "data");
    mkdirSync(dataDir, { recursive: true });
    const fake = join(home, "fake-caddy");
    writeFileSync(fake, `#!/bin/sh\necho "$@" > "${join(home, "caddy-args.txt")}"\necho $$ > "${join(home, "caddy.pid")}"\nexec sleep 300\n`, { mode: 0o755 });
    const port = await freePortBlock([0, 1]);
    const child = spawn(process.execPath, ["--experimental-strip-types", join(SERVER_DIR, "perseva.ts"), "serve", "--domain", "psv.example.test", "--port", String(port), "--data-dir", dataDir], {
      cwd: join(SERVER_DIR, ".."),
      env: { PATH: process.env.PATH ?? "", HOME: home, USERPROFILE: home, PSV_WEBHOOK_PORT: String(port + 1), PSV_BROWSER_CONNECTION: join(home, "browser-connection.json"), PSV_CADDY_PATH: fake },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout?.on("data", (chunk) => (out += String(chunk)));
    child.stderr?.on("data", (chunk) => (out += String(chunk)));
    try {
      const deadline = Date.now() + 60_000;
      while (!out.includes("Get a pairing code:") && Date.now() < deadline && child.exitCode === null) await new Promise((r) => setTimeout(r, 200));
      expect(out).toContain("https: Caddy serves https://psv.example.test");
      expect(out).toMatch(/^Reach {4}… https:\/\/psv\.example\.test doesn't answer yet/m);
      const pairOut = spawnSync(process.execPath, ["--experimental-strip-types", join(SERVER_DIR, "perseva.ts"), "pair", "--port", String(port), "--data-dir", dataDir], { cwd: join(SERVER_DIR, ".."), env: { PATH: process.env.PATH ?? "", HOME: home }, encoding: "utf8" }).stdout;
      expect(pairOut).toContain("Link           https://psv.example.test/pair#code=");
      const args = readFileSync(join(home, "caddy-args.txt"), "utf8").trim();
      expect(args).toMatch(/^run --config .*Caddyfile --adapter caddyfile$/);
      const caddyfile = readFileSync(join(dataDir, "caddy", "Caddyfile"), "utf8");
      expect(caddyfile).toContain("psv.example.test {");
      expect(caddyfile).toContain(`reverse_proxy 127.0.0.1:${port}`);
      expect(caddyfile).toContain(`reverse_proxy 127.0.0.1:${port + 1}`);
    } finally {
      // Cleanup must not mask the real failure: a server that never reached
      // the Caddy step has no pid file, and the assertions above already
      // named what actually went wrong.
      const caddyPid = existsSync(join(home, "caddy.pid")) ? Number(readFileSync(join(home, "caddy.pid"), "utf8").trim() || "0") : 0;
      child.kill("SIGTERM");
      await exited(child);
      await new Promise((r) => setTimeout(r, 300));
      if (caddyPid) expect(() => process.kill(caddyPid, 0)).toThrow();
      await removeTempDir(home);
    }
  }, 120_000);
});
