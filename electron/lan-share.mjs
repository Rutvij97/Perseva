// This computer's own server for a phone on the same Wi-Fi. The server listens on this computer's private network
// addresses while the person has the switch on (server/lan-share.ts), and tells main where it can be reached.
const OFF = Object.freeze({ on: false, url: null, problem: null });

/**
 * `allowed()` is false while an organization's policy keeps remote access off. `apply` takes the saved switch,
 * `attach` each new server process; a server process forgets its share when it exits. `recheck` follows a change in
 * `allowed()`.
 */
export function createLanShare({ allowed = () => true, timeoutMs = 5_000, setTimer = setTimeout } = {}) {
  let server = null;
  let wanted = false;
  let shown = OFF;
  let waiting = null;

  const read = (message) => ({ on: message.on === true, url: typeof message.url === "string" ? message.url : null, problem: typeof message.error === "string" ? message.error : null });

  /** Tells the server and waits for its answer; a server that is gone or silent leaves the share shown as off. */
  function tell() {
    const on = wanted && allowed();
    if (!server) return Promise.resolve(shown = OFF);
    waiting?.(shown);
    return new Promise((resolve) => {
      const done = (state) => {
        if (waiting !== done) return;
        waiting = null;
        resolve(state);
      };
      waiting = done;
      setTimer(() => done(shown), timeoutMs).unref?.();
      try {
        server.postMessage({ type: "perseva:lan-share", on });
      } catch {
        shown = OFF;
        done(shown);
      }
    });
  }

  return {
    apply(on) {
      wanted = on === true;
      return tell();
    },
    attach(proc, on) {
      server = proc;
      shown = OFF;
      wanted = on === true;
      proc.once?.("exit", () => {
        if (server !== proc) return;
        server = null;
        shown = OFF;
      });
      return tell();
    },
    recheck: () => tell(),
    /** The server's answer, and its word when this computer's network changes. */
    receive(message) {
      if (message?.type !== "perseva:lan-share-state") return false;
      shown = read(message);
      waiting?.(shown);
      return true;
    },
    state: () => shown,
  };
}
