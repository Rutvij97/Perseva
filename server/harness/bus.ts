// Fan-in event bus — port of upstream's ProviderService fan-in + EventNdjsonLogger tee, minus Effect.
import { appendFile } from "node:fs/promises";
import { join } from "node:path";

import { EVENTS_DIR } from "../config.ts";
import { flushNativeLog } from "../drivers/native.ts";
import { redactSecrets } from "../redact.ts";
import { batchSaves } from "../save-batch.ts";
import { capThreadLog, currentThreadLogCap } from "../thread-log-rotation.ts";
import { newId, type ProviderAdapter, type ProviderInstance, type RuntimeEvent, type RuntimeEventListener } from "../contracts.ts";
import { LiveTextGate, sameStream, type TextDelta } from "../live-text-gate.ts";
import { LiveSteps } from "./live-steps.ts";
import { ProgressGate } from "./progress-gate.ts";

const INCOMPLETE_LOG_MESSAGE =
  "Canonical event history is incomplete: Perseva could not write one or more events to disk. Live updates will continue.";

const DELTA_MERGE_MS = 50;
/** How long a run of streamed text may wait to be written to the log as one line. */
const LOG_TEXT_HOLD_MS = 3_000;

const MAX_BATCH_LINES = 64;

const MAX_QUEUED_EVENTS = 4096;
const MAX_QUEUED_BYTES = 32 * 1024 * 1024;

export type EventLogAppend = (
  path: string,
  data: string,
  options?: { mode?: number },
) => void | Promise<void>;

const defaultAppend: EventLogAppend = (path, data, options) => appendFile(path, data, options);

type QueuedLog = { event: RuntimeEvent; line: string; bytes: number };


/** What changes the chat's status line, and so makes a waiting status report stale; a heartbeat or a token count does not. */
const STATUS_LINE_EVENTS = new Set<RuntimeEvent["type"]>(["turn.started", "content.delta", "item.started", "item.completed", "request.opened"]);

function isTerminalEvent(event: RuntimeEvent): boolean {
  if (event.type === "turn.completed" || event.type === "cap.exhausted" || event.type === "session.exited") {
    return true;
  }
  return event.type === "runtime.error" && event.terminal === true;
}

export class EventBus {
  private listeners = new Set<RuntimeEventListener>();
  private unsubscribes = new Map<string, () => void>();
  private pendingLogWarnings = new Map<string, RuntimeEvent>();
  private pendingText = new Map<string, { event: TextDelta; timer: ReturnType<typeof setTimeout> }>();
  private heldText = new Map<string, { event: TextDelta; timer: ReturnType<typeof setTimeout> }>();
  private logText = new LiveTextGate();
  private readonly appendLog: EventLogAppend;
  private queued: QueuedLog[] = [];
  private lastRedacted: { event: RuntimeEvent; shown: RuntimeEvent } | undefined;
  private queuedBytes = 0;
  private pumping = false;
  private kickScheduled = false;
  private readonly drainWaiters: Array<() => void> = [];
  private readonly queuedLogWarnings = new Map<string, RuntimeEvent>();
  // A status-line report is live only: delivered to listeners, never queued for the log.
  private readonly progress = new ProgressGate((event) => {
    if (this.pendingText.has(event.threadId)) this.flushThread(event.threadId);
    this.deliver(event);
  });
  private readonly adapters = new Map<string, ProviderAdapter>();
  private readonly steps = new LiveSteps({
    offer: (event) => this.progress.offer(event),
    enginePid: (event) => this.adapters.get(event.providerInstanceId ?? "")?.enginePid?.(event.threadId),
  });

  private readonly gate?: (event: RuntimeEvent) => boolean;

  /** `gate` sees each adapter event first; true means it took the event and publishes what it chooses. */
  constructor(appendLog: EventLogAppend = defaultAppend, gate?: (event: RuntimeEvent) => boolean) {
    this.appendLog = appendLog;
    this.gate = gate;
  }

  attach(instances: ProviderInstance[]) {
    for (const instance of instances) {
      this.detach(instance.instanceId);
      this.adapters.set(instance.instanceId, instance.adapter);
      const unsub = instance.adapter.onEvent((event) => {
        // An adapter may only emit events for its own driver kind.
        if (event.provider !== instance.driverKind) {
          console.error(`bus: dropped cross-driver event from ${instance.instanceId}`);
          return;
        }
        const stamped = { ...event, providerInstanceId: instance.instanceId };
        if (!this.gate?.(stamped)) this.publish(stamped);
      });
      this.unsubscribes.set(instance.instanceId, unsub);
    }
  }

  publish(raw: RuntimeEvent) {
    if (raw.type === "turn.progress") {
      this.progress.offer(this.steps.progress(raw));
      return;
    }
    if (raw.type === "item.output") {
      this.steps.output(raw);
      return;
    }
    const event = this.steps.observe(raw, isTerminalEvent(raw));
    if (STATUS_LINE_EVENTS.has(event.type) || isTerminalEvent(event)) this.progress.supersede(event.threadId, isTerminalEvent(event));
    const pending = this.pendingText.get(event.threadId);
    if (event.type === "content.delta") {
      if (pending && sameStream(pending.event, event)) {
        pending.event = { ...pending.event, delta: pending.event.delta + event.delta };
        return;
      }
      if (pending) this.flushThread(event.threadId);
      const timer = setTimeout(() => this.flushThread(event.threadId), DELTA_MERGE_MS);
      timer.unref?.();
      this.pendingText.set(event.threadId, { event, timer });
      return;
    }
    if (pending) this.flushThread(event.threadId);
    this.write(event);
    this.steps.announce(event);
  }

  flush(): Promise<void> {
    for (const threadId of Array.from(this.pendingText.keys())) this.flushThread(threadId);
    for (const threadId of Array.from(this.heldText.keys())) this.releaseText(threadId, true);
    for (const rest of this.logText.close()) this.enqueue(rest);
    return this.flushDisk();
  }

  async flushWithin(ms: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
      // Not unref'd: the caller is waiting on this answer before it exits.
      timer = setTimeout(() => resolve(false), ms);
    });
    try {
      return await Promise.race([this.flush().then(() => this.pendingLogWarnings.size === 0), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  private flushThread(threadId: string) {
    const pending = this.pendingText.get(threadId);
    if (!pending) return;
    // Gone from the map before delivery: a listener may publish on this thread.
    this.pendingText.delete(threadId);
    clearTimeout(pending.timer);
    this.write(pending.event);
  }

  private write(event: RuntimeEvent) {
    // Queue first, then deliver: a listener publishing during delivery queues after this, so the log keeps publication order.
    this.log(event);
    this.deliver(event);
    if (!isTerminalEvent(event)) return;
    flushNativeLog(event.threadId);
    void this.flushDisk();
  }

  /** The log keeps one line for a run of streamed text, where a page watching live gets every piece: thousands of
   * pieces would push the tool calls before them out of every reader's window. The run is written when anything else
   * happens on its conversation, when the stream changes, or after a moment, so a crash loses seconds of it at most. */
  private log(event: RuntimeEvent) {
    const held = this.heldText.get(event.threadId);
    if (event.type === "content.delta") {
      if (held && sameStream(held.event, event)) {
        held.event = { ...held.event, delta: held.event.delta + event.delta };
        return;
      }
      if (held) this.releaseText(event.threadId, true);
      const timer = setTimeout(() => this.releaseText(event.threadId, false), LOG_TEXT_HOLD_MS);
      timer.unref?.();
      this.heldText.set(event.threadId, { event, timer });
      return;
    }
    if (held) this.releaseText(event.threadId, true);
    for (const settled of this.logText.pass(event)) this.enqueue(settled);
  }

  /** `ended`: the run is over, so it is written whole. After a moment's wait it is not, and a last word that may be
   * the first part of a secret waits for the piece that follows: masked alone, the two halves would show it. */
  private releaseText(threadId: string, ended: boolean) {
    const held = this.heldText.get(threadId);
    if (!held) return;
    this.heldText.delete(threadId);
    clearTimeout(held.timer);
    for (const settled of this.logText.pass(held.event, ended)) this.enqueue(settled);
  }

  private enqueue(event: RuntimeEvent) {
    // People paste this log into bug reports: scrub credential-shaped content as the native tee does.
    const line = JSON.stringify(this.redacted(event));
    const bytes = Buffer.byteLength(line);
    const overCount = this.queued.length >= MAX_QUEUED_EVENTS;
    const overBytes = this.queued.length > 0 && this.queuedBytes + bytes > MAX_QUEUED_BYTES;
    if ((overCount || overBytes) && !isTerminalEvent(event)) {
      if (!this.queuedLogWarnings.has(event.threadId)) {
        const warning = this.logWarning(event);
        this.queuedLogWarnings.set(event.threadId, warning);
        // Queued before delivery: listeners may publish synchronously.
        this.push(warning);
        console.error("bus: canonical event log queue is full");
        this.deliver(warning);
      }
      return;
    }
    this.queuedLogWarnings.delete(event.threadId);
    this.push(event, line, bytes);
  }

  /**
   * An event as anything outside the server may see it: the log, and a page watching the turn live. Security invariant:
   * both get this one form, so the stream never shows a secret the log masks. The newest is kept, so the event being
   * delivered is scrubbed once however many ask.
   */
  redacted(event: RuntimeEvent): RuntimeEvent {
    if (this.lastRedacted?.event !== event) this.lastRedacted = { event, shown: redactSecrets(event) as RuntimeEvent };
    return this.lastRedacted.shown;
  }

  private push(event: RuntimeEvent, line = JSON.stringify(this.redacted(event)), bytes = Buffer.byteLength(line)) {
    this.queued.push({ event, line, bytes });
    this.queuedBytes += bytes;
    this.kick();
  }

  private kick() {
    if (this.pumping || this.kickScheduled) return;
    this.kickScheduled = true;
    queueMicrotask(() => {
      this.kickScheduled = false;
      if (this.queued.length === 0 || this.pumping) {
        this.settleDrain();
        return;
      }
      this.pumping = true;
      void this.drain().catch((error: unknown) => {
        console.error("bus: canonical event log drain failed", error);
      }).finally(() => {
        this.pumping = false;
        if (this.queued.length > 0) this.kick();
        else this.settleDrain();
      });
    });
  }

  private flushDisk(): Promise<void> {
    if (this.queued.length === 0 && !this.pumping && !this.kickScheduled) return Promise.resolve();
    return new Promise((resolve) => {
      this.drainWaiters.push(resolve);
      this.kick();
    });
  }

  private settleDrain() {
    if (this.queued.length > 0 || this.pumping || this.kickScheduled) return;
    const waiters = this.drainWaiters.splice(0);
    for (const resolve of waiters) resolve();
  }

  private async drain(): Promise<void> {
    if (this.queued.length === 0) return;
    const batch = this.queued.splice(0, MAX_BATCH_LINES);
    let bytes = 0;
    for (const item of batch) bytes += item.bytes;
    this.queuedBytes -= bytes;
    const groups: { threadId: string; items: QueuedLog[] }[] = [];
    for (const item of batch) {
      const last = groups.at(-1);
      if (last && last.threadId === item.event.threadId) last.items.push(item);
      else groups.push({ threadId: item.event.threadId, items: [item] });
    }
    for (const group of groups) await this.appendGroup(group.threadId, group.items);
    if (this.queued.length > 0) await this.drain();
  }

  private async appendGroup(threadId: string, items: QueuedLog[]): Promise<void> {
    const warning = this.pendingLogWarnings.get(threadId);
    const events = items.map((item) => item.event);
    const lines = items.map((item) => item.line);
    if (warning) lines.unshift(JSON.stringify(warning));
    const file = join(EVENTS_DIR, `${threadId}.ndjson`);
    try {
      await this.appendLog(file, lines.join("\n") + "\n", { mode: 0o600 });
      if (warning) this.pendingLogWarnings.delete(threadId);
      capThreadLog(file, currentThreadLogCap());
    } catch (error) {
      this.noteDiskFailure(events[0], error);
    } finally {
      const queuedWarning = this.queuedLogWarnings.get(threadId);
      if (queuedWarning && events.includes(queuedWarning)) this.queuedLogWarnings.delete(threadId);
    }
  }

  private logWarning(event: RuntimeEvent): RuntimeEvent {
    return {
      eventId: newId(),
      provider: event.provider,
      providerInstanceId: event.providerInstanceId,
      threadId: event.threadId,
      createdAt: new Date().toISOString(),
      turnId: event.turnId,
      type: "runtime.error",
      message: INCOMPLETE_LOG_MESSAGE,
    };
  }

  /** Never through publish(): that would retry the same failed write and recurse. */
  private noteDiskFailure(event: RuntimeEvent, error: unknown) {
    if (this.pendingLogWarnings.has(event.threadId)) return;
    const warning = this.logWarning(event);
    this.pendingLogWarnings.set(event.threadId, warning);
    console.error("bus: canonical event log write failed", error);
    this.deliver(warning);
  }

  private deliver(event: RuntimeEvent) {
    batchSaves(() => {
      for (const listener of Array.from(this.listeners)) {
        try {
          listener(event);
        } catch (e) {
          console.error("bus: listener threw", e);
        }
      }
    });
  }

  subscribe(listener: RuntimeEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  detachAll() {
    for (const id of this.unsubscribes.keys()) this.detach(id);
  }

  detach(instanceId: string) {
    this.unsubscribes.get(instanceId)?.();
    this.unsubscribes.delete(instanceId);
    this.adapters.delete(instanceId);
    void this.flush();
  }
}
