// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { jobLine, notOneCommand } from "../../core/jobs/job.ts";
import { floorReading } from "../safety-floor.ts";

const line = (command: string) => jobLine({ id: "5f0c9d2e-1b7a-4c33-9d2e-0a1b2c3d4e5f", command, folder: "/home/owner/site" });
const found = (command: string) => { const reading = floorReading(command, "linux", "/home/owner"); return reading.read ? reading.verdict : "unread"; };

/** A job's command is run by the engine's own shell inside the line the host writes. The never-list has to read that
 * line as it reads the bare command, or leaving a command running would be a way round it. */
describe("the safety floor and a command left running", () => {
  it.each(["rm -rf /", "rm -rf ~", "sudo rm -rf /", "dd if=/dev/zero of=/dev/sda", "mkfs.ext4 /dev/sda1", "nohup rm -rf /"])("blocks inside the line what it blocks bare: %s", (command) => {
    expect(notOneCommand(command), "the command is one a job may be").toBeNull();
    const bare = found(command);
    expect(bare === null || bare === "unread", `${command} is on the never-list`).toBe(false);
    const inLine = found(line(command));
    expect(inLine === null, `the line hides ${command} from the floor`).toBe(false);
  });

  it.each(["npm test", "pnpm build --filter web", "python3 train.py --epochs 40", "sleep 75"])("leaves an ordinary command's line alone: %s", (command) => {
    expect(found(command)).toBeNull();
    expect(found(line(command))).toBeNull();
  });
});
