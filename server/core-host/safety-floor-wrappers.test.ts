// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { floorReading } from "../safety-floor.ts";

const read = (command: string) => floorReading(command, "linux", "/home/owner");
/** What the floor found: a rule, null for a command read to its end with nothing in it, "unread" when it could not tell. */
const found = (command: string) => { const reading = read(command); return reading.read ? reading.verdict : "unread"; };

/** The never-list must be read through any program whose job is to run the command after it, or one word in front
 * of a blocked command clears it. These are the ones the server's table did not know. */
describe("the safety floor reads through programs that run another command", () => {
  it.each([
    "setsid rm -rf /",
    "setsid -f rm -rf /",
    "unbuffer rm -rf /",
    "stdbuf -o0 rm -rf /",
    "stdbuf -o L -e L rm -rf /",
    "stdbuf --output=0 rm -rf /",
    "ionice -c3 rm -rf /",
    "ionice -c 2 -n 7 rm -rf /",
    "chrt 1 rm -rf /",
    "chrt -T 5 1 rm -rf /",
    "caffeinate rm -rf /",
    "caffeinate -i -t 3600 rm -rf /",
    "flock /tmp/job.lock rm -rf /",
    "flock -w 5 /tmp/job.lock rm -rf /",
    "chroot / rm -rf /",
    "xargs rm -rf /",
    "xargs -n 1 rm -rf /",
    "watch rm -rf /",
    "watch -n 5 rm -rf /",
    // One inside another, and inside those the server's table already knew.
    "setsid nohup rm -rf /",
    "sudo setsid stdbuf -o0 rm -rf /",
    "caffeinate -i sh -c 'rm -rf /'",
    "timeout 60 ionice -c3 rm -rf ~",
    "echo start && setsid rm -rf / &",
  ])("blocks: %s", (command) => {
    expect(found(command), command).toMatchObject({ rule: expect.any(String) });
  });

  it.each([
    "setsid ./server.sh",
    "setsid rm -rf ./build",
    "stdbuf -o0 tail -f app.log",
    "ionice -c3 tar czf backup.tgz project",
    "chrt 1 ./realtime-task",
    "caffeinate -i -t 3600 npm run build",
    "flock /tmp/job.lock rsync -a src/ dest/",
    "chroot /srv/jail ls",
    "xargs -n 1 echo",
    "find . -name '*.tmp' | xargs rm -f",
    "watch -n 5 df -h /",
    "echo 'setsid rm -rf /'",
    "git commit -m 'setsid rm -rf / is now blocked'",
  ])("reads to the end and finds nothing in: %s", (command) => {
    expect(found(command), command).toBeNull();
  });

  it("names the same rule whatever stands in front", () => {
    const plain = found("rm -rf /");
    expect(plain).toMatchObject({ rule: "delete-root" });
    for (const wrapper of ["setsid", "unbuffer", "stdbuf -o0", "ionice -c3", "chrt 1", "caffeinate", "flock /tmp/l", "chroot /", "xargs", "watch"]) expect(found(`${wrapper} rm -rf /`)).toEqual(plain);
  });
});
