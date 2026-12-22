// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PhoneSetupController } from "./PhoneSetupFlow";
import { PAIRING_RENEW_MS, PhonePairingQr } from "./PhonePairingQr";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

it("renews the code on its timer though the setup flow hands it a new controller every second", () => {
  const renewals = vi.fn(async () => {});
  // As the setup flow does: a new object, and a new `act`, on every draw.
  const controller = () => ({ state: { pairing: { code: "1234" } }, pairingLink: null, renewPairing: () => renewals() }) as unknown as PhoneSetupController;
  const draw = () => act(() => root.render(createElement(PhonePairingQr, { c: controller(), signedIn: true })));
  draw();
  for (let second = 1; second <= PAIRING_RENEW_MS / 1_000 + 1; second += 1) {
    act(() => { vi.advanceTimersByTime(1_000); });
    draw();
  }
  expect(renewals).toHaveBeenCalledTimes(1);
});
