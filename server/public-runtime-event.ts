// Copyright (c) 2026 the Perseva authors.
import type { RuntimeEvent } from "../shared/runtime-events.ts";
import { LiveTextGate } from "./live-text-gate.ts";

const liveText = new LiveTextGate();

/**
 * A runtime event as the live stream carries it, as the events to send in its place. Security invariant: a page
 * watching a turn sees no more than the log keeps of it. `redacted` is the bus's own masked form of an event (held
 * secrets and credential-shaped text gone from every string it carries), and the exact command, command line and
 * files of an approval request never leave the server at all. Streamed text goes through `gate` first, so a secret an
 * engine spreads over several pieces is masked as one.
 */
export function publicRuntimeEvents(event: RuntimeEvent, redacted: (event: RuntimeEvent) => RuntimeEvent, gate = liveText): RuntimeEvent[] {
  return gate.pass(event).map((live) => {
    const shown = redacted(live);
    return shown.type === "request.opened" ? { ...shown, command: undefined, commandLine: undefined, reads: undefined } : shown;
  });
}
