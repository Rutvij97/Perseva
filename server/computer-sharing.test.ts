import { describe, expect, it } from "vitest";
import type { AutoVmClaimSlot } from "./auto-vm-claims.ts";
import { createComputerSharing } from "./computer-sharing.ts";
import { CONTROL_BUSY } from "./control-client.ts";
import { TurnResources } from "./turn-resources.ts";

type Slot = Pick<AutoVmClaimSlot, "owner" | "localVm" | "targetKey" | "lazy" | "claimed" | "failed">;

function world() {
  let now = 0;
  const resources = new TurnResources(() => now);
  const slots = new Map<string, Slot>();
  const targets = new Map<string, { key: string }>();
  let lease: { threadId: string; botId: string } | null = null;
  const sharing = createComputerSharing({
    slot: (threadId) => slots.get(threadId),
    lease: () => lease,
    target: (threadId) => targets.get(threadId),
    resources,
    holder: (owner, asker) => (asker === "private" ? undefined : { name: "Perseva", task: `task of ${owner.threadId}` }),
  });
  const vm = { key: "bot:one" };
  const holds = (threadId: string, botId: string, slot: Partial<Slot> = { lazy: true, claimed: true }) => {
    const owner = { threadId, generation: `${threadId}-1` };
    slots.set(threadId, { owner, localVm: true, ...slot });
    targets.set(threadId, vm);
    lease = { threadId, botId };
    resources.claim("computer:vm:bot:one", owner);
    return owner;
  };
  const waits = (threadId: string, slot: Partial<Slot> = { lazy: true }) => {
    const owner = { threadId, generation: `${threadId}-1` };
    slots.set(threadId, { owner, localVm: true, targetKey: "bot:one", ...slot });
    return { botId: "one", ...owner };
  };
  return { sharing, resources, vm, holds, waits, slots, tick: (ms: number) => { now += ms; }, free: () => { lease = null; } };
}

describe("a shell command beside the turn that holds the desktop", () => {
  it("runs on the desktop another conversation of the same bot has up", () => {
    const w = world();
    w.holds("long-job", "one");
    expect(w.sharing.shellVm(w.waits("quick-ask"))).toBe(w.vm);
  });

  it("never runs beside another bot's turn", () => {
    const w = world();
    w.holds("long-job", "two");
    expect(w.sharing.shellVm(w.waits("quick-ask"))).toBeUndefined();
  });

  it("waits while the holder is still bringing the desktop up, or failed to", () => {
    const w = world();
    w.holds("long-job", "one", { lazy: true, claimed: false });
    expect(w.sharing.shellVm(w.waits("quick-ask"))).toBeUndefined();
    w.holds("long-job", "one", { lazy: true, claimed: true, failed: true });
    expect(w.sharing.shellVm(w.waits("quick-ask"))).toBeUndefined();
  });

  it("runs beside a holder that claimed the desktop when its turn started", () => {
    const w = world();
    w.holds("long-job", "one", {});
    expect(w.sharing.shellVm(w.waits("quick-ask"))).toBe(w.vm);
  });

  it("is not for a turn with no desktop, a turn that has its own, a failed claim, or an older turn of the conversation", () => {
    const w = world();
    w.holds("long-job", "one");
    expect(w.sharing.shellVm({ botId: "one", threadId: "no-desktop", generation: "g" })).toBeUndefined();
    expect(w.sharing.shellVm(w.waits("quick-ask", { lazy: true, claimed: true }))).toBeUndefined();
    expect(w.sharing.shellVm(w.waits("quick-ask", { lazy: true, failed: true }))).toBeUndefined();
    expect(w.sharing.shellVm({ ...w.waits("quick-ask"), generation: "older" })).toBeUndefined();
    expect(w.sharing.shellVm({ botId: "one", threadId: "long-job", generation: "long-job-1" })).toBeUndefined();
  });

  it("never runs on a desktop other than the one its turn mounted", () => {
    const w = world();
    w.holds("long-job", "one");
    expect(w.sharing.shellVm(w.waits("quick-ask", { lazy: true, targetKey: "pool:1" }))).toBeUndefined();
  });

  it("stops once nobody holds the desktop", () => {
    const w = world();
    w.holds("long-job", "one");
    w.free();
    expect(w.sharing.shellVm(w.waits("quick-ask"))).toBeUndefined();
  });

  it("counts running commands so the desktop is not put to sleep under them", async () => {
    const w = world();
    let release!: () => void;
    const first = w.sharing.runShell("bot:one", () => new Promise<string>((resolve) => { release = () => resolve("done"); }));
    const second = w.sharing.runShell("bot:one", () => Promise.reject(new Error("exit")));
    expect(w.sharing.shellRunning("bot:one")).toBe(true);
    await expect(second).rejects.toThrow("exit");
    expect(w.sharing.shellRunning("bot:one")).toBe(true);
    release();
    await expect(first).resolves.toBe("done");
    expect(w.sharing.shellRunning("bot:one")).toBe(false);
    expect(w.sharing.shellRunning("bot:two")).toBe(false);
    expect(w.sharing.shellsRunning()).toBe(0);
  });
});

describe("what a screen call hears while another turn has the computer", () => {
  it("names who has it, for how long, and that shell commands still run", () => {
    const w = world();
    w.holds("long-job", "one");
    const asker = w.waits("quick-ask");
    w.resources.startWaiting("computer:vm:bot:one", asker);
    w.tick(42 * 60_000);
    const text = w.sharing.queuedText(asker) ?? "";
    expect(text.startsWith(CONTROL_BUSY)).toBe(true);
    expect(text).toContain("Perseva is running task of long-job, for 42 minutes so far.");
    expect(text).toContain("Shell commands (vm_exec) still run while it is busy, without the screen; screen actions and attaching files from this computer wait.");
  });

  it("does not name a holder the asking conversation may not read, nor offer the shell beside another bot", () => {
    const w = world();
    w.holds("long-job", "two");
    const asker = { ...w.waits("private") };
    w.resources.startWaiting("computer:vm:bot:one", asker);
    expect(w.sharing.queuedText(asker)).toBe(CONTROL_BUSY);
  });

  it("speaks of the computer's holder, not of a browser the turn is also queued for", () => {
    const w = world();
    w.resources.claim("browser:one", { threadId: "browsing", generation: "g" });
    w.holds("long-job", "one");
    const asker = w.waits("quick-ask");
    w.resources.startWaiting("browser:one", asker);
    w.resources.startWaiting("computer:vm:bot:one", asker);
    expect(w.sharing.queuedText(asker)).toContain("task of long-job");
  });

  it("has nothing to say for a turn that is not queued", () => {
    const w = world();
    w.holds("long-job", "one");
    expect(w.sharing.queuedText(w.waits("quick-ask"))).toBeUndefined();
  });

  it("is the plain refusal while the computer is kept for a conversation that has not claimed it yet", () => {
    const w = world();
    const holder = w.holds("long-job", "one");
    const asker = w.waits("quick-ask");
    w.resources.startWaiting("computer:vm:bot:one", asker);
    w.resources.keep("long-job", 60_000, 60_000);
    w.resources.release(holder);
    expect(w.sharing.queuedText(asker)).toBe(CONTROL_BUSY);
  });
});
