import { CUA_DRIVER_VERSION, CUA_SOCKET, cuaExecArgs, wholeScreenshot } from "./container-computer.ts";

type Run = (args: string[], timeoutMs?: number) => Promise<{ stdout: string }>;

/**
 * Whether the desktop inside a running container can take a bot's next action.
 *
 * "alive" asks the driver one question over its socket: enough before a turn, between steps and while waiting for a
 * start, where the container was already proved whole. "full" also checks the driver's version, its own health report
 * and that a real picture of the whole screen comes back: for the settings page, after a create or start, and after a
 * failure. "answers" is "full" without reading the picture back: for a desktop on another server, where the picture
 * would cross the network on every check. Returns null when ready, else why not.
 */
export async function desktopProblem(run: Run, container: string, depth: "alive" | "answers" | "full"): Promise<string | null> {
  const cua = (args: string[]) => cuaExecArgs(args, { container });
  try {
    if (depth !== "alive") {
      const expected = `cua-driver ${CUA_DRIVER_VERSION}`;
      const version = await run(cua(["--version"]), 8000);
      if (version.stdout.trim() !== expected) throw new Error(`expected ${expected}`);
    }
    await run(cua(["status", "--socket", CUA_SOCKET]), 8000);
    if (depth === "alive") return null;
    const health = await run(cua(["call", "health_report", "{}", "--socket", CUA_SOCKET]), 15_000);
    const report = JSON.parse(health.stdout) as { schema_version?: string; overall?: string; checks?: unknown[] };
    if (
      report.schema_version !== "1" ||
      !Array.isArray(report.checks) ||
      (report.overall !== "ok" && report.overall !== "degraded")
    ) {
      throw new Error(`Cua health report is ${report.overall ?? "invalid"}`);
    }
    if (depth === "answers") {
      await run(cua(["call", "get_desktop_state", "{}", "--socket", CUA_SOCKET]), 20_000);
      return null;
    }
    const shot = "/tmp/perseva-readiness.png";
    await run(cua(["call", "get_desktop_state", "{}", "--socket", CUA_SOCKET, "--screenshot-out-file", shot]), 20_000);
    const captured = await run(["exec", container, "base64", "-w0", shot], 20_000);
    if (!wholeScreenshot(Buffer.from(captured.stdout.trim(), "base64")).ok) {
      throw new Error("Cua Driver returned an incomplete readiness screenshot");
    }
    return null;
  } catch (error) {
    const seen = error instanceof Error ? error.message.slice(0, 320) : "";
    try {
      const log = await run(["exec", container, "tail", "-n", "4", "/var/log/supervisor/cua-driver.error.log"], 4000);
      return log.stdout.replace(/\s+/g, " ").trim().slice(0, 320) || seen || "not ready";
    } catch {
      return seen || "not ready";
    }
  }
}
