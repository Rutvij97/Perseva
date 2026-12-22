import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { removeTempDir } from "../../testing/cleanup.ts";
import { BrowserHostError, diagnoseLaunchFailure, LIBRARIES_COMMAND, missingLibraries, SANDBOX_STEPS, sandboxDisabled } from "./host-setup.ts";

const folders: string[] = [];
afterAll(async () => { for (const folder of folders) await removeTempDir(folder); });

describe("host setup", () => {

  it("names the sandbox when Chrome says it has none, and never turns it off by itself", async () => {
    const diagnosis = await diagnoseLaunchFailure({ executable: "/opt/chrome", output: "[0101/000000.000:FATAL:zygote_host_impl_linux.cc] No usable sandbox! ...", platform: "darwin" });
    expect(diagnosis).toBeInstanceOf(BrowserHostError);
    expect(diagnosis?.kind).toBe("sandbox");
    expect(diagnosis?.message).toContain(SANDBOX_STEPS);
    expect(diagnosis?.message).not.toMatch(/browser setup/);
    // The named steps exist in this repository, and the viewer names the same place and command.
    expect(readFileSync(new URL("../../../docs/deploy-vps.md", import.meta.url), "utf8")).toMatch(/^### Ubuntu 24\.04 browser sandbox$/m);
    expect(SANDBOX_STEPS).toBe('docs/deploy-vps.md, "Ubuntu 24.04 browser sandbox"');
    expect(SANDBOX_STEPS).not.toMatch(/https?:/);
    const viewer = readFileSync(new URL("../../../src/lib/browser-stream-client.ts", import.meta.url), "utf8");
    expect(viewer).toContain(JSON.stringify(SANDBOX_STEPS));
    expect(viewer).toContain(`"${LIBRARIES_COMMAND}"`);
    expect(LIBRARIES_COMMAND).toBe("sudo perseva browser install --with-deps");
    expect(new BrowserHostError("libraries", ["libnss3.so"]).message).toContain(LIBRARIES_COMMAND);
    expect(await diagnoseLaunchFailure({ executable: "/opt/chrome", output: "something else", platform: "darwin" })).toBeNull();
    expect(sandboxDisabled({})).toBe(false);
    expect(sandboxDisabled({ OMB_BROWSER_SANDBOX: "0" })).toBe(true);
  });

  it.skipIf(process.platform === "win32")("asks the browser's own loader which libraries are missing, in the environment the browser launched with", async () => {
    const dir = mkdtempSync(join(tmpdir(), "omb-host-setup-test-"));
    folders.push(dir);
    const chrome = join(dir, "chrome");
    writeFileSync(chrome, `#!/bin/sh\nprintf '%s' "$HOME" > '${dir}/home'\necho "chrome: error while loading shared libraries: libnss3.so: cannot open shared object file" >&2\nexit 127\n`, { mode: 0o755 });
    const env = { PATH: "/usr/bin:/bin", HOME: "/home/someone" };
    expect(await missingLibraries(chrome, env)).toEqual(["libnss3.so"]);
    expect(readFileSync(join(dir, "home"), "utf8")).toBe("/home/someone");
    expect(await diagnoseLaunchFailure({ executable: chrome, output: "", platform: "linux", env })).toMatchObject({ kind: "libraries", libraries: ["libnss3.so"] });
  });

});
