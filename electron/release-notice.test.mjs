// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it, vi } from "vitest";

import { releaseRepository, releaseSource } from "../shared/release-source.ts";
import { appReleaseSource, createReleaseNotice, laterRelease, selfUpdatingMacApp } from "./release-notice.mjs";

const source = appReleaseSource("github:acme/perseva");
const release = (tag, page = `https://github.com/acme/perseva/releases/tag/${tag}`) => ({ ok: true, status: 200, json: async () => ({ tag_name: tag, html_url: page }) });

function notice(options = {}) {
  let putOff = options.putOff ?? null;
  const asked = [];
  const opened = [];
  const states = [];
  const made = createReleaseNotice({
    current: "0.1.92", source,
    fetchJson: options.fetchJson ?? (async () => release(options.tag ?? "v0.1.93", options.page)),
    ask: async (version) => { asked.push(version); return options.answer ?? "download"; },
    open: async (url) => { opened.push(url); },
    remembered: { read: () => putOff, write: (version) => { putOff = version; } },
    setState: (state) => states.push(state.status),
  });
  return { ...made, asked, opened, states, putOff: () => putOff };
}

describe("where a desktop build reads its releases", () => {
  it("is the same place the server and the page read them, for every way a repository is written", () => {
    for (const repository of ["acme/perseva", "github:acme/perseva", "https://github.com/acme/perseva.git", { type: "git", url: "git+https://github.com/acme/perseva.git" }, undefined, "", "perseva", "https://gitlab.com/acme/perseva", "acme/perseva/extra", { url: 7 }, null]) {
      const shared = releaseSource(releaseRepository(repository));
      expect(appReleaseSource(repository), JSON.stringify(repository)).toEqual(shared ? { latest: shared.latest, page: shared.page } : null);
    }
  });
});

describe("a Mac app that macOS's updater can install over", () => {
  const said = (words, ok = true) => async () => ({ ok, said: words });
  it("is one signed with a developer identity, and no other", async () => {
    expect(await selfUpdatingMacApp("/Applications/Perseva.app", said("Authority=Developer ID Application: Example (ABCDE12345)\nTeamIdentifier=ABCDE12345\n"))).toBe(true);
    expect(await selfUpdatingMacApp("/Applications/Perseva.app", said("Signature=adhoc\nTeamIdentifier=not set\n"))).toBe(false);
    expect(await selfUpdatingMacApp("/Applications/Perseva.app", said("code object is not signed at all\n", false))).toBe(false);
    expect(await selfUpdatingMacApp("/Applications/Perseva.app", async () => { throw new Error("no codesign"); })).toBe(false);
  });
});

describe("the notice of a newer version", () => {
  it("compares whole versions and takes nothing else for one", () => {
    expect(laterRelease("0.1.93", "0.1.92")).toBe(true);
    expect(laterRelease("v0.2.0", "0.1.92")).toBe(true);
    expect(laterRelease("0.1.92", "0.1.92")).toBe(false);
    expect(laterRelease("0.1.9", "0.1.10")).toBe(false);
    for (const odd of ["", "latest", "1.2", "1.2.3-rc.1"]) expect(laterRelease(odd, "0.1.92"), odd).toBe(false);
  });

  it("asks once about a newer version and opens that release's page when the person says so", async () => {
    const made = notice();
    expect(await made.check()).toBe("opened");
    expect(made.asked).toEqual(["0.1.93"]);
    expect(made.opened).toEqual(["https://github.com/acme/perseva/releases/tag/v0.1.93"]);
  });

  it("does not ask again at a later launch about a version the person put off, and asks when they check by hand", async () => {
    const made = notice({ answer: "later" });
    expect(await made.check()).toBe("later");
    expect(made.putOff()).toBe("0.1.93");
    expect(await made.check()).toBe("put-off");
    expect(made.asked).toHaveLength(1);
    expect(await made.check(true)).toBe("later");
    expect(made.asked).toHaveLength(2);
    expect(made.opened).toEqual([]);
    expect(made.states).toEqual(["checking", "idle"]);
  });

  it("says nothing when this is the newest version, or the list cannot be read", async () => {
    expect(await notice({ tag: "v0.1.92" }).check()).toBe("current");
    expect(await notice({ tag: "nightly" }).check()).toBe("failed");
    const down = notice({ fetchJson: async () => ({ ok: false, status: 503, json: async () => ({}) }) });
    expect(await down.check(true)).toBe("failed");
    expect(down.asked).toEqual([]);
    expect(down.states).toEqual(["checking", "idle"]);
  });

  it("opens the list of releases, never a page outside it", async () => {
    for (const page of ["https://evil.example/perseva", "javascript:alert(1)", "https://github.com/acme/other/releases/tag/v9", undefined]) {
      const made = notice({ page: page ?? null });
      await made.check();
      expect(made.opened, String(page)).toEqual(["https://github.com/acme/perseva/releases"]);
    }
  });

  it("looks once at a time", async () => {
    const fetchJson = vi.fn(async () => release("v0.1.93"));
    const made = notice({ fetchJson });
    await Promise.all([made.check(), made.check(), made.check(true)]);
    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(made.asked).toHaveLength(1);
  });
});
