import { describe, expect, it } from "vitest";
import { desktopProblem } from "./computer-probe.ts";
import { CUA_DRIVER_VERSION } from "./container-computer.ts";

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(600), Buffer.from("IEND", "ascii")]);

function desktop(answers: { version?: string; status?: Error; health?: string; shot?: string; log?: string | Error }) {
  const asked: string[] = [];
  const run = async (args: string[]) => {
    const key = args.join(" ");
    const pick = (name: string, value: string | Error | undefined, fallback: string) => {
      asked.push(name);
      if (value instanceof Error) throw value;
      return { stdout: value ?? fallback };
    };
    if (key.endsWith("--version")) return pick("version", answers.version, `cua-driver ${CUA_DRIVER_VERSION}\n`);
    if (key.includes(" status --socket ")) return pick("status", answers.status, "running\n");
    if (key.includes("health_report")) return pick("health", answers.health, JSON.stringify({ schema_version: "1", overall: "ok", checks: [] }));
    if (key.includes("get_desktop_state")) return pick("screenshot", undefined, "{}");
    if (key.includes("base64")) return pick("read", answers.shot, png.toString("base64"));
    if (key.includes("tail -n 4")) return pick("log", answers.log, "");
    throw new Error(`unexpected ${key}`);
  };
  return { asked, run };
}

describe("whether a desktop can take a bot's next action", () => {
  it("asks the driver one question for the routine check", async () => {
    const fake = desktop({});
    expect(await desktopProblem(fake.run, "desk", "alive")).toBeNull();
    expect(fake.asked).toEqual(["status"]);
  });

  it("checks version, health and a whole picture of the screen for the full one", async () => {
    const fake = desktop({});
    expect(await desktopProblem(fake.run, "desk", "full")).toBeNull();
    expect(fake.asked).toEqual(["version", "status", "health", "screenshot", "read"]);
  });

  it("gives the driver's own last log lines as the reason when a check fails, else what the check saw", async () => {
    const logged = desktop({ status: new Error("connect ECONNREFUSED"), log: "  X display :1 did not become ready\n within 45 seconds \n" });
    expect(await desktopProblem(logged.run, "desk", "alive")).toBe("X display :1 did not become ready within 45 seconds");

    const silent = desktop({ status: new Error("connect ECONNREFUSED") });
    expect(await desktopProblem(silent.run, "desk", "alive")).toBe("connect ECONNREFUSED");

    const noLog = desktop({ status: new Error("connect ECONNREFUSED"), log: new Error("container is not running") });
    expect(await desktopProblem(noLog.run, "desk", "alive")).toBe("connect ECONNREFUSED");
  });

  it("fails the full check on the wrong driver, an unhealthy report or a cut-off picture", async () => {
    expect(await desktopProblem(desktop({ version: "cua-driver 0.1.0\n" }).run, "desk", "full")).toBe(`expected cua-driver ${CUA_DRIVER_VERSION}`);
    expect(await desktopProblem(desktop({ health: JSON.stringify({ schema_version: "1", overall: "failed", checks: [] }) }).run, "desk", "full"))
      .toBe("Cua health report is failed");
    expect(await desktopProblem(desktop({ shot: Buffer.from("not a picture").toString("base64") }).run, "desk", "full"))
      .toBe("Cua Driver returned an incomplete readiness screenshot");
  });
});
