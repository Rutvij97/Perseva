import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { phoneSettingsAction, SidebarPhoneButton } from "./SidebarPhoneButton";

it("is one plain button that opens Settings on pairing a device", () => {
  const html = renderToStaticMarkup(createElement(SidebarPhoneButton, { density: "icons", onOpen() {} }));
  expect(html).toContain('aria-label="Pair a device"');
  expect(html).toContain("mx-auto");
  expect(phoneSettingsAction()).toEqual({ type: "toggleAppSettings", open: true, section: "companion", phonePairing: true });
});
