export interface SseFanoutClient {
  res: {
    write(chunk: string): boolean;
    writableLength: number;
    once(event: "drain", listener: () => void): unknown;
  };
  backpressured: boolean;
  /** The client's idempotent lifecycle owner: it leaves the fanout and stops the heartbeat before ending the response. */
  close(): void;
}

/** Past this, cut the client loose; its EventSource reconnects and replays via Last-Event-ID. */
export const SSE_MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

/** The most event streams open at once. A person's devices and tabs are a handful; each stream holds a buffer and a
 * heartbeat, so a caller that keeps opening them is told to come back instead of being served without end. */
export const SSE_MAX_STREAMS = 256;

/** Whether another stream fits. When it does not, the caller is answered and nothing is opened. */
export function sseRoomFor(open: number, res: { writeHead(status: number, headers: Record<string, string>): unknown; end(body: string): unknown }): boolean {
  if (open < SSE_MAX_STREAMS) return true;
  res.writeHead(503, { "content-type": "application/json", "retry-after": "5" });
  res.end(JSON.stringify({ error: "too many live connections to this server are open; close a tab or a device and try again" }));
  return false;
}

export type SseFanoutOutcome = "sent" | "dropped" | "disconnected";

/** Only screen captures are skipped while backpressured; durable events are always written, or the client is disconnected to replay them. */
export function deliverSseFrame(client: SseFanoutClient, kind: string, frame: string): SseFanoutOutcome {
  if (client.res.writableLength > SSE_MAX_BUFFERED_BYTES) {
    client.close();
    return "disconnected";
  }
  if (client.backpressured && kind === "screen") return "dropped";
  try {
    if (!client.res.write(frame) && !client.backpressured) {
      // write() returns false past the 16 KB highWaterMark, which one screen frame clears: it means "not drained yet", and without the drain listener the flag latches forever.
      client.backpressured = true;
      client.res.once("drain", () => {
        client.backpressured = false;
      });
    }
    return "sent";
  } catch {
    return "disconnected";
  }
}

export interface SseHeartbeatStream {
  write(chunk: string): boolean;
  end(): void;
  writableEnded: boolean;
  writableLength: number;
  destroyed: boolean;
  on(event: "error", listener: (error: Error) => void): unknown;
}

const SSE_HEARTBEAT_FRAME = `: keepalive\n\ndata: ${JSON.stringify({ kind: "ping" })}\n\n`;

/** Heartbeats `res` while `live()` holds. The returned close stops the heartbeat and runs `onClose` once, before the response ends; it runs by itself when the stream ends, errors or stops being live. */
export function openSseHeartbeat(res: SseHeartbeatStream, options: { everyMs: number; live: () => boolean; onClose: () => void }): () => void {
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    clearInterval(timer);
    options.onClose();
    if (!res.writableEnded && !res.destroyed) res.end();
  };
  const timer = setInterval(() => {
    // A client that reads nothing must not pile heartbeats up either: the same limit as a frame's.
    if (res.writableEnded || res.destroyed || !options.live() || res.writableLength > SSE_MAX_BUFFERED_BYTES) return close();
    try {
      res.write(SSE_HEARTBEAT_FRAME);
    } catch {
      close();
    }
  }, options.everyMs);
  // Node reports a failed write, such as one after end, as an asynchronous 'error' event on the response; unhandled, it exits the process.
  res.on("error", close);
  return close;
}
