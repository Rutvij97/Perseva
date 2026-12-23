// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { DialogScrim } from "./DialogScrim";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  Element.prototype.animate = vi.fn(() => ({}) as Animation);
  vi.useFakeTimers();
});
afterEach(async () => { flushSync(() => root.unmount()); await Promise.resolve(); vi.useRealTimers(); document.body.innerHTML = ""; Object.assign(Element.prototype, { animate: undefined }); });

const show = (question = false) => flushSync(() => root.render(createElement(DialogScrim, { question, className: "z-60" },
  createElement("div", { role: "dialog", id: "one", className: "ui-modal" }, createElement("input", { name: "secret", defaultValue: "typed" })))));

it("is a sheet on a phone unless it is a question", () => {
  show();
  expect(host.querySelector("[data-dialog]")?.getAttribute("data-dialog")).toBe("sheet");
  show(true);
  expect(host.querySelector("[data-dialog]")?.getAttribute("data-dialog")).toBe("question");
});

it("leaves a still, inert, unnamed copy to fade, then nothing", async () => {
  show();
  flushSync(() => root.render(null));
  await Promise.resolve();
  const copy = document.body.querySelector<HTMLElement>(":scope > [data-dialog]")!;
  expect(copy.inert).toBe(true);
  expect(copy.querySelector("[role], [id], [name]")).toBeNull();
  expect(copy.querySelector("input")!.value).toBe("typed");
  vi.advanceTimersByTime(500);
  expect(document.querySelector("[data-dialog]")).toBeNull();
});
