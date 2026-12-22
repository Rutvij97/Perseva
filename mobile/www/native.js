// Copyright (c) 2026 the Perseva authors.
// The phone's side of the screen: its saved server, pairing, the camera. In a plain browser, where there is no phone
// underneath, a stand-in keeps the screen usable for looking at it.

const QR_CODE = 0, BACK_CAMERA = 1, ADAPTIVE = 3;

function onPhone(cap) {
  const call = (method, options = {}) => cap.nativePromise("PersevaShell", method, options);
  return {
    async saved() {
      const found = await call("saved");
      return typeof found?.origin === "string" && found.origin ? { origin: found.origin, name: found.name ?? "" } : null;
    },
    /** "signed-in", "signed-out" or "unreachable". */
    async check(origin) {
      try { return (await call("check", { origin })).state; } catch { return "unreachable"; }
    },
    async pair(origin, code, name, attemptId) {
      try { return await call("pair", { origin, code, name, attemptId }); } catch (error) { return { ok: false, error: String(error?.message ?? error) }; }
    },
    open: (origin) => call("open", { origin }),
    forget: () => call("forget"),
    /** The scanned text, null when the person closed the camera, or `{ denied: true }` when the phone refused the camera. */
    async scan() {
      try {
        const result = await cap.nativePromise("CapacitorBarcodeScanner", "scanBarcode", {
          hint: QR_CODE, scanInstructions: "Point the camera at the code Perseva shows", scanButton: false, scanText: " ",
          cameraDirection: BACK_CAMERA, scanOrientation: ADAPTIVE,
        });
        return typeof result?.ScanResult === "string" && result.ScanResult ? result.ScanResult : null;
      } catch (error) {
        return /permission|denied|not allowed/i.test(String(error?.message ?? error)) ? { denied: true } : null;
      }
    },
  };
}

function inBrowser() {
  let saved = null;
  return {
    saved: async () => saved,
    check: async () => "unreachable",
    pair: async (origin) => { saved = { origin, name: "" }; return { ok: false, unreachable: true }; },
    open: async () => {},
    forget: async () => { saved = null; },
    scan: async () => window.prompt("Paste a pairing link"),
  };
}

export function nativeShell() {
  const cap = globalThis.Capacitor;
  return cap?.isNativePlatform?.() ? onPhone(cap) : inBrowser();
}
