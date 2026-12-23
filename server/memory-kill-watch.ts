import { randomBytes } from "node:crypto";

export interface ContainerExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** The container's count of processes killed for memory rose while the command ran. */
  memoryKilled: boolean;
}

/** The count is read before and after in the same exec; a changed count is flagged on stderr under a name only this call
 * knows. cgroup v2 keeps it in memory.events, v1 in memory.oom_control. */
const SCRIPT = `k() { cat /sys/fs/cgroup/memory.events /sys/fs/cgroup/memory/memory.oom_control 2>/dev/null | sed -n 's/^oom_kill //p' | head -n 1; }; b=$(k); sh -lc "$1"; c=$?; [ "$(k)" = "$b" ] || printf '\\n%s\\n' "$2" >&2; exit $c`;

export function memoryKillWatch(command: string): { args: string[]; read: (stderr: string) => { stderr: string; memoryKilled: boolean } } {
  const flag = `perseva-memory-kill-${randomBytes(8).toString("hex")}`, tail = `\n${flag}\n`;
  return {
    args: ["sh", "-c", SCRIPT, "sh", command, flag],
    read: (stderr) => stderr.endsWith(tail) ? { stderr: stderr.slice(0, -tail.length), memoryKilled: true } : { stderr, memoryKilled: false },
  };
}
