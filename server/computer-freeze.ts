import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ContainerComputerStatus } from "./container-computer.ts";

type Run = (args: string[], timeoutMs?: number) => Promise<{ stdout: string }>;

/** What the freezer reads and writes, so a test can stand in for /proc and /sys. */
export interface FreezeFiles {
  read(path: string): Promise<string>;
  write(path: string, value: string): Promise<void>;
}

const hostFiles: FreezeFiles = {
  read: (path) => readFile(path, "utf8"),
  write: (path, value) => writeFile(path, value),
};

const CGROUP_ROOT = "/sys/fs/cgroup";
/** Swap left free on the host after a frozen desktop's memory has moved there. */
const SWAP_HEADROOM = 256 * 1024 * 1024;
/** The swap allowance each desktop had before it was frozen, to put back when it wakes. */
const swapBefore = new Map<string, string>();

/** The control group that carries a container's memory limit, or null where this host does not show one this process can reach. */
async function memoryGroup(run: Run, container: string, files: FreezeFiles): Promise<string | null> {
  const pid = Number((await run(["inspect", "--format", "{{.State.Pid}}", container], 8000)).stdout.trim());
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const line = (await files.read(`/proc/${pid}/cgroup`)).split("\n").find((entry) => entry.startsWith("0::"));
  if (!line) return null;
  let group = join(CGROUP_ROOT, line.slice(3).trim());
  // Some runtimes put the processes one level below the group that holds the limit.
  for (let level = 0; level < 3 && group.startsWith(`${CGROUP_ROOT}/`); level += 1, group = dirname(group)) {
    const limit = (await files.read(join(group, "memory.max")).catch(() => "max")).trim();
    if (limit !== "max") return group;
  }
  return null;
}

/**
 * A frozen desktop runs nothing, but its memory stays in RAM because a desktop is created with no swap allowance. This
 * lets a frozen one use the host's swap and asks the kernel to move its memory there, so RAM goes back to the server
 * and the desktop still wakes with every window as it was. Linux with control groups v2 only, and only where this
 * process may write the desktop's group (a rootless runtime); anywhere else it does nothing. Returns the bytes moved.
 */
export async function parkFrozenMemory(
  run: Run,
  container: string,
  platform: NodeJS.Platform = process.platform,
  files: FreezeFiles = hostFiles,
): Promise<number> {
  if (platform !== "linux") return 0;
  try {
    const group = await memoryGroup(run, container, files);
    if (!group) return 0;
    const used = Number((await files.read(join(group, "memory.current"))).trim());
    if (!Number.isFinite(used) || used <= 0) return 0;
    const free = Number(/^SwapFree:\s+(\d+) kB/m.exec(await files.read("/proc/meminfo"))?.[1] ?? 0) * 1024;
    if (free >= used + SWAP_HEADROOM) {
      const allowance = (await files.read(join(group, "memory.swap.max"))).trim();
      if (!swapBefore.has(container)) swapBefore.set(container, allowance);
      await files.write(join(group, "memory.swap.max"), "max");
    }
    // The kernel answers with an error when it could not move every byte asked for; what it did move still counts.
    await files.write(join(group, "memory.reclaim"), String(used)).catch(() => {});
    const left = Number((await files.read(join(group, "memory.current"))).trim());
    return Number.isFinite(left) ? Math.max(0, used - left) : 0;
  } catch {
    return 0;
  }
}

/** Puts back the swap allowance a desktop had before it was frozen. Memory already in swap comes back as it is touched. */
export async function unparkMemory(
  run: Run,
  container: string,
  platform: NodeJS.Platform = process.platform,
  files: FreezeFiles = hostFiles,
): Promise<void> {
  if (platform !== "linux") return;
  try {
    const group = await memoryGroup(run, container, files);
    if (group) await files.write(join(group, "memory.swap.max"), swapBefore.get(container) ?? "0");
    swapBefore.delete(container);
  } catch {
  }
}

type IdleAction = "freeze" | "stop";

/** How long a desktop sits quiet before it is frozen. Waking costs about a second, so this can be short. */
export const LOCAL_VM_FREEZE_AFTER_MS = 10 * 60_000;

/**
 * What a quiet desktop is put through. Early (ten quiet minutes) it is frozen: nothing inside runs, its memory moves
 * to swap where the host allows, and a task or a person looking wakes it in about a second with every window still
 * open. When the full idle time is up it is stopped for real, which frees everything. "later" asks the timer to come
 * back at the full time; "busy" asks for one more whole window, for a desktop first frozen only then (an idle time of
 * ten minutes or less). A runtime that cannot freeze, or a freeze that fails, leaves the desktop running until the
 * full time and stops it then, as before.
 */
export async function idleLocalVm(
  status: Pick<ContainerComputerStatus, "container" | "managed" | "frozen" | "runtime">,
  act: (action: IdleAction) => Promise<Pick<ContainerComputerStatus, "stopped_at" | "frozen">>,
  recordStop: (stoppedAt: string | null | undefined) => void,
  stage: "early" | "full" = "full",
): Promise<void | "busy" | "later"> {
  if (!status.managed || (status.container !== "running" && !status.frozen)) return;
  if (status.container === "running" && status.runtime !== "container") {
    const frozen = await act("freeze").then((after) => after.frozen === true, () => false);
    if (frozen) return stage === "early" ? "later" : "busy";
  }
  if (stage === "early") return "later";
  recordStop((await act("stop")).stopped_at);
}

/**
 * For a person about to look at a desktop or take it over: a frozen one is thawed first, so they never meet a
 * "stopped" computer that is only asleep. Anything else is answered as it is found. A thaw that fails is not an error
 * here; the status that comes back says what is wrong.
 */
export async function wakeFrozen<T extends { frozen?: boolean }>(read: () => Promise<T>, thaw: () => Promise<unknown>, touch: () => void): Promise<T> {
  const status = await read();
  if (!status.frozen) return status;
  try {
    await thaw();
    touch();
  } catch {
  }
  return read();
}
