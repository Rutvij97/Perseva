// Copyright (c) 2026 the Perseva authors.
// A build that cannot replace itself still says when a newer version is out: a dialog of this app's own, and the
// download page in the person's browser. A Mac app is such a build until it is signed with a developer identity,
// because macOS's updater installs over no other.
import { execFile } from "node:child_process";

/** What codesign says about the app at `appPath`, without holding the app's own process up while it runs. */
const signature = (appPath) => new Promise((resolve) => {
  execFile("/usr/bin/codesign", ["-dv", "--verbose=2", appPath], { timeout: 5_000 }, (error, stdout, stderr) => resolve({ ok: !error, said: `${stdout ?? ""}${stderr ?? ""}` }));
});

/** Whether macOS's own updater could install over the app at `appPath`: not when it is unsigned or signed ad hoc. */
export async function selfUpdatingMacApp(appPath, read = signature) {
  try {
    const { ok, said } = await read(appPath);
    return ok && /^TeamIdentifier=(?!not set)\S+/m.test(said) && !/^Signature=adhoc/m.test(said);
  } catch {
    return false;
  }
}

/**
 * Where a build's releases are read, from its package.json `repository`; null when that names no GitHub repository.
 * The server and the page read the same word (shared/release-source.ts), and a test holds the two to one answer.
 */
export function appReleaseSource(repository) {
  const url = repository && typeof repository === "object" ? repository.url : undefined;
  const text = typeof repository === "string" ? repository : typeof url === "string" ? url : "";
  const match = /^(?:github:|(?:git\+)?https:\/\/github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(text.trim());
  return match ? { latest: `https://api.github.com/repos/${match[1]}/releases/latest`, page: `https://github.com/${match[1]}/releases` } : null;
}

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** Whether `latest` is a later X.Y.Z than `current`; a version in any other shape is never later. */
export function laterRelease(latest, current) {
  const a = VERSION.exec(String(latest).trim())?.slice(1).map(Number);
  const b = VERSION.exec(String(current).trim())?.slice(1).map(Number);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/**
 * Looks for a newer release and asks the person about it. `ask(version)` shows the dialog and answers "download" or
 * anything else for later; `open(url)` opens the download page; `remembered` keeps the version last put off, so a launch
 * does not ask about that one again, while a check the person asked for always does. Security: the page opened is the
 * release's own only when it is under this build's releases, and that list of releases otherwise.
 */
export function createReleaseNotice({ current, source, fetchJson = fetch, ask, open, remembered, setState = () => {}, log = () => {} }) {
  let running = null;

  async function look(manual) {
    if (manual) setState({ status: "checking" });
    try {
      const response = await fetchJson(source.latest, {
        headers: { accept: "application/vnd.github+json", "user-agent": "perseva-desktop" },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error(`the release list answered ${response.status}`);
      const release = await response.json();
      const tag = typeof release?.tag_name === "string" ? release.tag_name : "";
      if (!VERSION.test(tag)) throw new Error("the newest release names no version");
      const version = tag.replace(/^v/, "");
      if (!laterRelease(version, current)) return "current";
      if (!manual && remembered.read() === version) return "put-off";
      const page = typeof release.html_url === "string" && release.html_url.startsWith(`${source.page}/`) ? release.html_url : source.page;
      if ((await ask(version)) !== "download") {
        remembered.write(version);
        return "later";
      }
      await open(page);
      return "opened";
    } catch (error) {
      log(`release notice: ${error instanceof Error ? error.message : String(error)}`);
      return "failed";
    } finally {
      if (manual) setState({ status: "idle" });
    }
  }

  return {
    /** One look at a time: a check asked for while another runs shares its answer. */
    check(manual = false) {
      running ??= look(manual).finally(() => { running = null; });
      return running;
    },
    install() {},
    installable: () => null,
  };
}
