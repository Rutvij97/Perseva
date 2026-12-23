import { describe, expect, it } from "vitest";
import { clipExecOutput, containerExec, perBotLocalVmTarget } from "./container-computer.ts";

const target = perBotLocalVmTarget("bot-under-test");

function fakeExec(result: { stdout?: string; stderr?: string; code?: number } = {}) {
  const calls: Array<{ command: string; args: string[]; timeout: number }> = [];
  const exec = async (command: string, args: string[], options: { timeout: number }) => {
    calls.push({ command, args, timeout: options.timeout });
    return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", code: result.code ?? 0 };
  };
  return { calls, exec };
}

describe("containerExec", () => {
  it("runs as the desktop user in the durable workspace, with the limit enforced inside the container", async () => {
    const { calls, exec } = fakeExec({ stdout: "hello\n" });
    const result = await containerExec(target, "echo hello", { runtime: "podman", exec, timeoutSeconds: 30 });
    expect(result).toEqual({ exitCode: 0, stdout: "hello\n", stderr: "", timedOut: false, memoryKilled: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.command).toBe("podman");
    expect(calls[0]!.args).toEqual([
      "exec", "-u", "cua", "-w", "/home/cua/workspace", "-e", "HOME=/home/cua", "-e", "DISPLAY=:1",
      target.containerName, "timeout", "-k", "5", "30", "sh", "-c", expect.stringContaining('sh -lc "$1"'), "sh", "echo hello", expect.stringMatching(/^perseva-memory-kill-[0-9a-f]{16}$/),
    ]);
    // The client waits a little longer than the in-container limit.
    expect(calls[0]!.timeout).toBe(50_000);
  });

  it("gives a command run beside another turn no screen", async () => {
    const { calls, exec } = fakeExec({});
    await containerExec(target, "ls", { runtime: "podman", exec, screen: false });
    expect(calls[0]!.args.slice(0, 9)).toEqual(["exec", "-u", "cua", "-w", "/home/cua/workspace", "-e", "HOME=/home/cua", "-e", "DISPLAY="]);
  });

  it("returns a failing command's exit code and stderr instead of throwing", async () => {
    const { exec } = fakeExec({ stderr: "ModuleNotFoundError: No module named 'reportlab'\n", code: 1 });
    expect(await containerExec(target, "python3 make.py", { runtime: "docker", exec })).toMatchObject({
      exitCode: 1,
      stderr: "ModuleNotFoundError: No module named 'reportlab'\n",
      timedOut: false,
    });
  });

  it("reports a stopped command as timed out", async () => {
    for (const code of [124, 137]) {
      const { exec } = fakeExec({ code });
      let at = 0;
      expect(await containerExec(target, "sleep 999", { runtime: "podman", exec, timeoutSeconds: 1, now: () => (at += 1_000) - 1_000 })).toMatchObject({ timedOut: true, exitCode: code });
    }
  });

  it("does not call a command killed before its time limit timed out", async () => {
    const { exec } = fakeExec({ code: 137 });
    let at = 0;
    expect(await containerExec(target, "tsc", { runtime: "podman", exec, timeoutSeconds: 300, now: () => (at += 40_000) - 40_000 })).toMatchObject({ timedOut: false, exitCode: 137 });
  });

  it("says so when a process was killed for memory while the command ran, and keeps the flag out of stderr", async () => {
    const calls: string[][] = [];
    const exec = async (_command: string, args: string[]) => { calls.push(args); return { stdout: "", stderr: `npm error code 1\n\n${args.at(-1)}\n`, code: 1 }; };
    expect(await containerExec(target, "npm ci", { runtime: "podman", exec })).toEqual({ exitCode: 1, stdout: "", stderr: "npm error code 1\n", timedOut: false, memoryKilled: true });
    const forged = async () => ({ stdout: "", stderr: "\nperseva-memory-kill-0000000000000000\n", code: 1 });
    expect(await containerExec(target, "echo", { runtime: "podman", exec: forged })).toMatchObject({ memoryKilled: false, stderr: "\nperseva-memory-kill-0000000000000000\n" });
    await containerExec(target, "true", { runtime: "podman", exec });
    expect(calls[1]!.at(-1)).not.toBe(calls[0]!.at(-1));
  });

  it("bounds the time limit and rejects an empty or oversized command", async () => {
    const { calls, exec } = fakeExec();
    await containerExec(target, "true", { runtime: "podman", exec, timeoutSeconds: 99_999 });
    await containerExec(target, "true", { runtime: "podman", exec, timeoutSeconds: -5 });
    expect(calls.map((call) => call.args[calls[0]!.args.indexOf("-k") + 2])).toEqual(["300", "1"]);
    await expect(containerExec(target, "   ", { runtime: "podman", exec })).rejects.toMatchObject({ status: 400 });
    await expect(containerExec(target, "x".repeat(20_001), { runtime: "podman", exec })).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(2);
    for (const timeoutSeconds of [NaN, Infinity, -Infinity]) {
      await expect(containerExec(target, "true", { runtime: "podman", exec, timeoutSeconds })).rejects.toMatchObject({ status: 400 });
    }
    expect(calls).toHaveLength(2);
  });

  it("keeps the start and the end of a long output, where the error usually is", () => {
    const long = `START${"x".repeat(50_000)}END`;
    const clipped = clipExecOutput(long);
    expect(clipped.length).toBeLessThan(20_100);
    expect(clipped.startsWith("START")).toBe(true);
    expect(clipped.endsWith("END")).toBe(true);
    expect(clipped).toContain("characters omitted");
    expect(clipExecOutput("short")).toBe("short");
  });
});
