import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { releaseSource } from "../shared/release-source.ts";
import { createUpdateChecker, installKind, isNewerVersion, serverReleaseSource, updateCommand } from "./update-check.ts";

const source = releaseSource("acme/perseva")!;
const release = (tag: string) =>
  ({ ok: true, status: 200, json: async () => ({ tag_name: tag, html_url: `https://github.com/acme/perseva/releases/tag/${tag}` }) }) as Response;
const github = (newest: string) => vi.fn(async (_url: string | URL | Request) => release(newest));

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("server update check", () => {
  it("tells how this server was installed", () => {
    const none = () => false;
    const root = ["", "srv", "Perseva", "server"].join(sep);
    const packaged = ["", "opt", "perseva", "npm", "lib", "node_modules", "perseva", "dist-server"].join(sep);
    expect(installKind({ desktopManaged: true, managed: false, serverRoot: root, exists: () => true })).toBe("desktop");
    expect(installKind({ desktopManaged: false, managed: true, serverRoot: root, exists: () => true })).toBe("managed");
    expect(installKind({ desktopManaged: false, managed: false, serverRoot: root, exists: (path) => path === "/.dockerenv" })).toBe("docker");
    expect(installKind({ desktopManaged: false, managed: false, serverRoot: root, exists: (path) => path === "/run/.containerenv" })).toBe("podman");
    expect(installKind({ desktopManaged: false, managed: false, service: true, serverRoot: packaged, exists: none })).toBe("service");
    expect(installKind({ desktopManaged: false, managed: false, serverRoot: packaged, exists: none })).toBe("npm");
    expect(installKind({ desktopManaged: false, managed: false, serverRoot: root, exists: (path) => path === join(root, "..", ".git") })).toBe("git");
    expect(installKind({ desktopManaged: false, managed: false, serverRoot: root, exists: none })).toBe("unknown");
  });

  it("compares release versions numerically and never reports a malformed one", () => {
    expect(isNewerVersion("v0.1.93", "0.1.92")).toBe(true);
    expect(isNewerVersion("0.1.10", "0.1.9")).toBe(true);
    expect(isNewerVersion("v0.2.0", "0.1.99")).toBe(true);
    expect(isNewerVersion("v0.1.92", "0.1.92")).toBe(false);
    expect(isNewerVersion("v0.1.91", "0.1.92")).toBe(false);
    expect(isNewerVersion("nightly", "0.1.92")).toBe(false);
    expect(isNewerVersion("v0.1.93", "unknown")).toBe(false);
    expect(isNewerVersion("v0.1.93", "0.1.93-rc.1")).toBe(true);
    expect(isNewerVersion("v0.1.93-rc.2", "0.1.93-rc.1")).toBe(true);
    expect(isNewerVersion("v0.1.93-rc.10", "0.1.93-rc.9")).toBe(true);
    expect(isNewerVersion("v0.1.93-rc.1", "0.1.93")).toBe(false);
    expect(isNewerVersion("v0.1.93-rc.1", "0.1.93-rc.1")).toBe(false);
    expect(isNewerVersion("v0.1.93-rc.1.1", "0.1.93-rc.1")).toBe(true);
  });

  it("reads the newest release and gives the update command for this install", async () => {
    const fetch = github("v0.1.93");
    expect(await createUpdateChecker({ current: "0.1.92", install: "docker", source, fetch })()).toEqual({
      current: "0.1.92",
      install: "docker",
      latest: "0.1.93",
      available: true,
      releaseUrl: "https://github.com/acme/perseva/releases/tag/v0.1.93",
      command: "git pull && docker compose up -d --build",
      restart: false,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("https://api.github.com/repos/acme/perseva/releases/latest", expect.anything());
    expect(await createUpdateChecker({ current: "0.1.92", install: "service", source, fetch })()).toMatchObject({ latest: "0.1.93", command: "sudo perseva update", restart: false });
    expect(await createUpdateChecker({ current: "0.1.92", install: "npm", source, fetch })()).toMatchObject({
      latest: "0.1.93", command: "npm install -g https://github.com/acme/perseva/releases/download/v0.1.93/perseva-0.1.93.tgz", restart: true,
    });
    expect(await createUpdateChecker({ current: "0.1.92", install: "git", source, fetch })()).toMatchObject({ command: "git pull && pnpm install", restart: true });
  });

  it("offers nothing to a server that is already on the newest version or past it", async () => {
    for (const current of ["0.1.93", "0.1.94", "0.2.0"]) {
      expect(await createUpdateChecker({ current, install: "service", source, fetch: github("v0.1.93") })()).toMatchObject({ available: false, latest: "0.1.93" });
    }
  });

  it("does not take a release with no version for one", async () => {
    for (const tag of ["nightly", "v1.2", "v1.2.3-rc.1", ""]) {
      await expect(createUpdateChecker({ current: "0.1.92", install: "service", source, fetch: github(tag) })(), tag).rejects.toThrow("names no version");
    }
    const unnamed = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }) as Response);
    await expect(createUpdateChecker({ current: "0.1.92", install: "service", source, fetch: unnamed })()).rejects.toThrow("names no version");
  });

  it("links the list of releases when the release names no page of its own, and never a page that is not HTTPS", async () => {
    const bare = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ tag_name: "v0.1.93", html_url: "javascript:alert(1)" }) }) as Response);
    expect(await createUpdateChecker({ current: "0.1.92", install: "service", source, fetch: bare })()).toMatchObject({ releaseUrl: "https://github.com/acme/perseva/releases" });
  });

  it("gives the last answer while the releases cannot be read, for a day", async () => {
    let now = 0;
    let down = false;
    const fetch = vi.fn(async () => (down ? ({ ok: false, status: 503, json: async () => ({}) }) as Response : release("v0.1.93")));
    const check = createUpdateChecker({ current: "0.1.92", install: "service", source, fetch, now: () => now });
    expect(await check()).toMatchObject({ available: true, latest: "0.1.93" });
    down = true;
    now = 2 * 60 * 60_000;
    expect(await check()).toMatchObject({ available: true, latest: "0.1.93" });
    now = 26 * 60 * 60_000;
    await expect(check()).rejects.toThrow("The release list answered 503");
  });

  it("says up to date, and asks at most once an hour", async () => {
    let now = 0;
    const fetch = github("v0.1.92");
    const check = createUpdateChecker({ current: "0.1.92", install: "service", source, fetch, now: () => now });
    expect(await check()).toMatchObject({ available: false, latest: "0.1.92", command: "sudo perseva update", restart: false });
    now = 59 * 60_000;
    await check();
    expect(fetch).toHaveBeenCalledTimes(1);
    now = 61 * 60_000;
    await check();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not look anything up for a desktop or hosted server", async () => {
    const fetch = vi.fn();
    for (const install of ["desktop", "managed"] as const) {
      expect(await createUpdateChecker({ current: "0.1.92", install, source, fetch })()).toEqual({ current: "0.1.92", install, available: false });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("fails clearly when the releases cannot be reached, waits five minutes, and then tries again", async () => {
    let now = 0;
    const fetch = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) }) as Response);
    const check = createUpdateChecker({ current: "0.1.92", install: "git", source, fetch, now: () => now });
    await expect(check()).rejects.toThrow("The release list answered 403");
    fetch.mockImplementation(async () => release("v0.1.93"));
    now = 4 * 60_000;
    await expect(check(), "an outage is not asked about on every check").rejects.toThrow("The release list answered 403");
    expect(fetch).toHaveBeenCalledTimes(1);
    now = 5 * 60_000;
    expect(await check()).toMatchObject({ available: true, command: "git pull && pnpm install", restart: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("a server with nowhere to read releases from", () => {
  it("answers that there is no update without asking anyone", async () => {
    const fetched = vi.fn();
    const check = createUpdateChecker({ current: "1.0.0", install: "npm", source: null, fetch: fetched as unknown as typeof fetch });
    expect(await check()).toEqual({ current: "1.0.0", install: "npm", available: false });
    expect(fetched).not.toHaveBeenCalled();
    expect(updateCommand("npm")).toBeUndefined();
  });
});

describe("where a server reads its releases", () => {
  const install = (pkg: unknown) => {
    const root = mkdtempSync(join(tmpdir(), "perseva-release-source-"));
    dirs.push(root);
    mkdirSync(join(root, "dist-server"));
    writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
    return join(root, "dist-server");
  };

  it("is the repository its own package names", () => {
    expect(serverReleaseSource(install({ name: "perseva", version: "0.1.93", repository: "github:acme/perseva" }), {})?.latest).toBe("https://api.github.com/repos/acme/perseva/releases/latest");
  });

  it("is nowhere while the package names none", () => {
    expect(serverReleaseSource(install({ name: "perseva", version: "0.1.93" }), {})).toBeNull();
    expect(serverReleaseSource(join(tmpdir(), "perseva-no-such-folder", "dist-server"), {})).toBeNull();
  });

  it("is the mirror its environment names, with or without a repository", () => {
    const env = { OMB_RELEASE_API: "http://127.0.0.1:9000", OMB_RELEASE_DOWNLOAD: "http://127.0.0.1:9000/files" };
    expect(serverReleaseSource(install({ name: "perseva" }), env)?.latest).toBe("http://127.0.0.1:9000/releases/latest");
    expect(serverReleaseSource(install({ name: "perseva", repository: "acme/perseva" }), env)?.file("0.2.0", "perseva-0.2.0.tgz")).toBe("http://127.0.0.1:9000/files/v0.2.0/perseva-0.2.0.tgz");
  });
});
