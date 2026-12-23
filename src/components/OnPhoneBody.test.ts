// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { popoverClosesOnPointer } from "@/hooks/use-popover-dismiss";
import { OnPhoneBody } from "./OnPhoneBody";

afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

it.each([true, false])("draws a menu over the whole app only on a phone (phone %s), and a tap in it does not close it", (phone) => {
  vi.stubGlobal("matchMedia", () => ({ matches: phone, addEventListener() {}, removeEventListener() {} }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  flushSync(() => root.render(createElement(OnPhoneBody, null, createElement("button", { id: "row" }))));
  const row = document.getElementById("row")!;
  expect(host.contains(row)).toBe(!phone);
  expect(popoverClosesOnPointer(row, host)).toBe(false);
  expect(popoverClosesOnPointer(document.body, host)).toBe(true);
  flushSync(() => root.unmount());
});
