// Copyright (c) 2026 the Perseva authors.
// Where this edition's versions are published. One place names it: `repository` in package.json, a GitHub repository.
// The server's update check, the desktop app's, the download links and the server's own update script all follow
// that one name, and while none is named nothing checks for, offers or downloads an update.

/** "owner/name" from a package.json `repository` value, or "" when it names no GitHub repository. */
export function releaseRepository(repository: unknown): string {
  const url = (repository as { url?: unknown } | null)?.url;
  const text = typeof repository === "string" ? repository : typeof url === "string" ? url : "";
  const match = /^(?:github:|(?:git\+)?https:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(text.trim());
  return match ? match[1]! : "";
}

/** The server package of one version, as a release carries it. */
export const serverPackageName = (version: string): string => `perseva-${version}.tgz`;
/** The Android app under the name every release gives it, so one link always fetches the newest. */
export const ANDROID_APP_FILE = "Perseva-android.apk";

export interface ReleaseSource {
  repository: string;
  /** The API address that answers with the newest release. */
  latest: string;
  /** The page that lists every release, for a person. */
  page: string;
  /** A file of the newest release. */
  newest(file: string): string;
  /** A file of one version's release. */
  file(version: string, name: string): string;
}

const httpBase = (value: string | undefined): string | null => {
  const text = value?.trim().replace(/\/+$/, "") ?? "";
  return /^https?:\/\/[^\s?#]+$/.test(text) ? text : null;
};

/**
 * The addresses releases are read from, or null when there is nowhere to read them. A `mirror` stands in for GitHub's
 * two bases: for a network that cannot reach GitHub, and for testing an update before a version is published.
 */
export function releaseSource(repository: string, mirror: { api?: string; download?: string } = {}): ReleaseSource | null {
  const api = httpBase(mirror.api) ?? (repository ? `https://api.github.com/repos/${repository}` : null);
  if (!api) return null;
  const download = httpBase(mirror.download) ?? (repository ? `https://github.com/${repository}/releases/download` : `${api}/download`);
  return {
    repository,
    latest: `${api}/releases/latest`,
    page: repository ? `https://github.com/${repository}/releases` : "",
    newest: (file) => (repository && !httpBase(mirror.download) ? `https://github.com/${repository}/releases/latest/download/${file}` : `${download}/latest/${file}`),
    file: (version, name) => `${download}/v${version}/${name}`,
  };
}
