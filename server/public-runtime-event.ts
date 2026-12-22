// Copyright (c) 2026 the Perseva authors.
import type { RuntimeEvent } from "../shared/runtime-events.ts";

/**
 * A runtime event as the live stream carries it. Security invariant: a page watching a turn sees no more than the log
 * keeps of it. `redacted` is the bus's own masked form of the event (held secrets and credential-shaped text gone from
 * every string it carries), and the exact command, command line and files of an approval request never leave the
 * server at all. A secret an engine spreads over two chunks of streamed text is masked only once the whole text is
 * known: in the finished message and the log, not in the chunks.
 */
export function publicRuntimeEvent(event: RuntimeEvent, redacted: (event: RuntimeEvent) => RuntimeEvent): RuntimeEvent {
  const shown = redacted(event);
  return shown.type === "request.opened" ? { ...shown, command: undefined, commandLine: undefined, reads: undefined } : shown;
}
