// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { ANDROID_APP_FILE, releaseRepository, releaseSource, serverPackageName } from "./release-source.ts";

describe("the repository a package.json names", () => {
  it("is read from every form npm accepts for GitHub", () => {
    for (const value of ["acme/perseva", "github:acme/perseva", "https://github.com/acme/perseva", "https://github.com/acme/perseva.git", "git+https://github.com/acme/perseva.git", { type: "git", url: "git+https://github.com/acme/perseva.git" }, " acme/perseva/ "]) {
      expect(releaseRepository(value), JSON.stringify(value)).toBe("acme/perseva");
    }
  });

  it("is nothing when none is named, or the name is not a GitHub repository", () => {
    for (const value of [undefined, null, "", 7, {}, { url: 7 }, "perseva", "https://gitlab.com/acme/perseva", "acme/perseva/extra", "https://github.com/acme", "acme/per seva", "../acme/perseva", "acme/perseva?x=1"]) {
      expect(releaseRepository(value), JSON.stringify(value)).toBe("");
    }
  });
});

describe("where releases are read from", () => {
  it("is GitHub, for a repository", () => {
    const source = releaseSource("acme/perseva")!;
    expect(source.latest).toBe("https://api.github.com/repos/acme/perseva/releases/latest");
    expect(source.page).toBe("https://github.com/acme/perseva/releases");
    expect(source.file("0.2.0", serverPackageName("0.2.0"))).toBe("https://github.com/acme/perseva/releases/download/v0.2.0/perseva-0.2.0.tgz");
    expect(source.newest(ANDROID_APP_FILE)).toBe("https://github.com/acme/perseva/releases/latest/download/Perseva-android.apk");
  });

  it("is nowhere while no repository is named", () => {
    expect(releaseSource("")).toBeNull();
    expect(releaseSource("", { api: "not an address" })).toBeNull();
  });

  it("is a mirror where one is named, with or without a repository", () => {
    const mirrored = releaseSource("acme/perseva", { api: "http://127.0.0.1:9000/api/", download: "http://127.0.0.1:9000/files" })!;
    expect(mirrored.latest).toBe("http://127.0.0.1:9000/api/releases/latest");
    expect(mirrored.file("0.2.0", "SHA256SUMS")).toBe("http://127.0.0.1:9000/files/v0.2.0/SHA256SUMS");
    expect(mirrored.page).toBe("https://github.com/acme/perseva/releases");
    const alone = releaseSource("", { api: "https://mirror.example.com/perseva" })!;
    expect(alone.latest).toBe("https://mirror.example.com/perseva/releases/latest");
    expect(alone.file("0.2.0", "a.tgz")).toBe("https://mirror.example.com/perseva/download/v0.2.0/a.tgz");
    expect(alone.page).toBe("");
  });

  it("takes no mirror that is not a plain web address", () => {
    for (const api of ["file:///etc/passwd", "javascript:alert(1)", "http://host/path?x=1", "http://host/a b", ""]) {
      expect(releaseSource("acme/perseva", { api })!.latest, api).toBe("https://api.github.com/repos/acme/perseva/releases/latest");
    }
  });
});
