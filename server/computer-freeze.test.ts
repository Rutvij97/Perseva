import { describe, expect, it } from "vitest";
import { idleLocalVm, parkFrozenMemory, unparkMemory, wakeFrozen, type FreezeFiles } from "./computer-freeze.ts";

const GROUP = "/sys/fs/cgroup/user.slice/libpod-abc.scope";
const MB = 1024 * 1024;

function host(overrides: Record<string, string> = {}) {
  const store: Record<string, string> = {
    "/proc/4242/cgroup": "0::/user.slice/libpod-abc.scope/container\n",
    // The processes sit one level below the group that carries the limit.
    [`${GROUP}/container/memory.max`]: "max\n",
    [`${GROUP}/memory.max`]: `${2048 * MB}\n`,
    [`${GROUP}/memory.current`]: `${600 * MB}\n`,
    [`${GROUP}/memory.swap.max`]: "0\n",
    "/proc/meminfo": "MemTotal: 4009000 kB\nSwapTotal: 4194300 kB\nSwapFree: 3800000 kB\n",
    ...overrides,
  };
  const writes: Array<[string, string]> = [];
  const files: FreezeFiles = {
    async read(path) {
      if (!(path in store)) throw new Error(`ENOENT ${path}`);
      return store[path];
    },
    async write(path, value) {
      writes.push([path, value]);
      if (path.endsWith("memory.reclaim")) {
        // The kernel moved all but 24 MB, then reported it could not finish: the usual answer.
        store[`${GROUP}/memory.current`] = `${24 * MB}\n`;
        throw new Error("EAGAIN");
      }
      store[path] = value;
    },
  };
  const run = async (args: string[]) => {
    if (args.join(" ") === "inspect --format {{.State.Pid}} desk") return { stdout: "4242\n" };
    throw new Error(`unexpected ${args.join(" ")}`);
  };
  return { files, writes, store, run };
}

describe("a frozen desktop's memory", () => {
  it("moves to swap through the group that holds the limit, and counts what moved even when the kernel stops short", async () => {
    const fake = host();

    const moved = await parkFrozenMemory(fake.run, "desk", "linux", fake.files);

    expect(moved).toBe(576 * MB);
    expect(fake.writes).toEqual([[`${GROUP}/memory.swap.max`, "max"], [`${GROUP}/memory.reclaim`, String(600 * MB)]]);
    await unparkMemory(fake.run, "desk", "linux", fake.files);
    expect(fake.writes.at(-1)).toEqual([`${GROUP}/memory.swap.max`, "0"]);
  });

  it("gets its old swap allowance back on waking", async () => {
    const fake = host({ [`${GROUP}/memory.swap.max`]: "1048576\n" });
    await parkFrozenMemory(fake.run, "desk", "linux", fake.files);

    await unparkMemory(fake.run, "desk", "linux", fake.files);

    expect(fake.writes.at(-1)).toEqual([`${GROUP}/memory.swap.max`, "1048576"]);
    // With nothing remembered (the server restarted while it was frozen) it goes back to none, as desktops are created.
    await unparkMemory(fake.run, "desk", "linux", fake.files);
    expect(fake.writes.at(-1)).toEqual([`${GROUP}/memory.swap.max`, "0"]);
  });

  it("is not let into swap the host does not have, though unused file cache is still given back", async () => {
    const fake = host({ "/proc/meminfo": "SwapTotal: 0 kB\nSwapFree: 0 kB\n" });

    await parkFrozenMemory(fake.run, "desk", "linux", fake.files);

    expect(fake.writes.map(([path]) => path)).toEqual([`${GROUP}/memory.reclaim`]);
  });

  it("does nothing off Linux, with no limited group in reach, or when the host refuses", async () => {
    const mac = host();
    expect(await parkFrozenMemory(mac.run, "desk", "darwin", mac.files)).toBe(0);
    expect(mac.writes).toEqual([]);

    const unlimited = host({ [`${GROUP}/memory.max`]: "max\n" });
    expect(await parkFrozenMemory(unlimited.run, "desk", "linux", unlimited.files)).toBe(0);
    expect(unlimited.writes).toEqual([]);

    const noPid = host();
    expect(await parkFrozenMemory(async () => ({ stdout: "0\n" }), "desk", "linux", noPid.files)).toBe(0);
    expect(await parkFrozenMemory(async () => { throw new Error("no such container"); }, "desk", "linux", noPid.files)).toBe(0);
    await expect(unparkMemory(async () => { throw new Error("gone"); }, "desk", "linux", noPid.files)).resolves.toBeUndefined();
  });
});

describe("what an idle window does to a desktop", () => {
  const acts = (results: Partial<Record<"freeze" | "stop", { frozen?: boolean; stopped_at?: string | null } | Error>>) => {
    const done: string[] = [];
    const recorded: Array<string | null | undefined> = [];
    return {
      done,
      recorded,
      act: async (action: "freeze" | "stop") => {
        done.push(action);
        const result = results[action];
        if (!result || result instanceof Error) throw result ?? new Error(`unexpected ${action}`);
        return result;
      },
      record: (at: string | null | undefined) => { recorded.push(at); },
    };
  };

  it("freezes a running one and asks for a second window", async () => {
    const fake = acts({ freeze: { frozen: true } });
    expect(await idleLocalVm({ container: "running", managed: true, runtime: "podman" }, fake.act, fake.record)).toBe("busy");
    expect(fake.done).toEqual(["freeze"]);
    expect(fake.recorded).toEqual([]);
  });

  it("stops a frozen one for real after that second window, and records why", async () => {
    const fake = acts({ stop: { stopped_at: "2026-12-12T08:00:00Z" } });
    expect(await idleLocalVm({ container: "stopped", frozen: true, managed: true, runtime: "docker" }, fake.act, fake.record)).toBeUndefined();
    expect(fake.done).toEqual(["stop"]);
    expect(fake.recorded).toEqual(["2026-12-12T08:00:00Z"]);
  });

  it("stops as before where freezing is not possible or did not take", async () => {
    const apple = acts({ stop: { stopped_at: "a" } });
    await idleLocalVm({ container: "running", managed: true, runtime: "container" }, apple.act, apple.record);
    expect(apple.done).toEqual(["stop"]);

    const refused = acts({ freeze: new Error("cgroup freezer missing"), stop: { stopped_at: "b" } });
    await idleLocalVm({ container: "running", managed: true, runtime: "docker" }, refused.act, refused.record);
    expect(refused.done).toEqual(["freeze", "stop"]);
    expect(refused.recorded).toEqual(["b"]);

    const stillRunning = acts({ freeze: { frozen: false }, stop: { stopped_at: "c" } });
    await idleLocalVm({ container: "running", managed: true, runtime: "docker" }, stillRunning.act, stillRunning.record);
    expect(stillRunning.done).toEqual(["freeze", "stop"]);
  });

  it("early, freezes a running one and comes back at the full time; a frozen one just waits for it", async () => {
    const running = acts({ freeze: { frozen: true } });
    expect(await idleLocalVm({ container: "running", managed: true, runtime: "podman" }, running.act, running.record, "early")).toBe("later");
    expect(running.done).toEqual(["freeze"]);

    const frozen = acts({});
    expect(await idleLocalVm({ container: "stopped", frozen: true, managed: true, runtime: "podman" }, frozen.act, frozen.record, "early")).toBe("later");
    expect(frozen.done).toEqual([]);
  });

  it("early, never stops a desktop that cannot be frozen: it runs on until the full time", async () => {
    const apple = acts({});
    expect(await idleLocalVm({ container: "running", managed: true, runtime: "container" }, apple.act, apple.record, "early")).toBe("later");
    expect(apple.done).toEqual([]);

    const refused = acts({ freeze: new Error("no freezer") });
    expect(await idleLocalVm({ container: "running", managed: true, runtime: "docker" }, refused.act, refused.record, "early")).toBe("later");
    expect(refused.done).toEqual(["freeze"]);
    expect(refused.recorded).toEqual([]);
  });

  it("leaves alone a desktop it does not own, and one already stopped", async () => {
    const fake = acts({});
    await idleLocalVm({ container: "running", managed: false, runtime: "docker" }, fake.act, fake.record);
    await idleLocalVm({ container: "stopped", managed: true, runtime: "docker" }, fake.act, fake.record);
    await idleLocalVm({ container: "missing", managed: true, runtime: "docker" }, fake.act, fake.record);
    expect(fake.done).toEqual([]);
  });
});

describe("a person about to look at a desktop", () => {
  it("gets a frozen one thawed first, and it is counted as in use from then", async () => {
    let frozen = true;
    const done: string[] = [];
    const status = await wakeFrozen(
      async () => ({ frozen, container: frozen ? "stopped" : "running" }),
      async () => { done.push("thaw"); frozen = false; },
      () => { done.push("touch"); },
    );
    expect(status).toEqual({ frozen: false, container: "running" });
    expect(done).toEqual(["thaw", "touch"]);
  });

  it("gets anything else as it is, untouched", async () => {
    const done: string[] = [];
    const status = await wakeFrozen(async () => ({ frozen: false, container: "stopped" }), async () => { done.push("thaw"); }, () => { done.push("touch"); });
    expect(status.container).toBe("stopped");
    expect(done).toEqual([]);
  });

  it("is told what is wrong, not thrown at, when the thaw fails", async () => {
    const done: string[] = [];
    const status = await wakeFrozen(async () => ({ frozen: true, container: "stopped" }), async () => { throw new Error("busy"); }, () => { done.push("touch"); });
    expect(status.frozen).toBe(true);
    expect(done).toEqual([]);
  });
});
