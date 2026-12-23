// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { askToConfirm, ConfirmQuestions } from "./ConfirmQuestions";

let root: Root;
beforeEach(() => { setLocale("en"); root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(() => { flushSync(() => root.unmount()); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const press = (label: string) => flushSync(() => [...document.querySelectorAll("button")].find((item) => item.textContent === label)!.click());
const ask = (...args: Parameters<typeof askToConfirm>) => { let answer!: Promise<boolean>; flushSync(() => { answer = askToConfirm(...args); }); return answer; };

it("asks in the app's own dialog and answers what was pressed", async () => {
  flushSync(() => root.render(createElement(ConfirmQuestions)));
  const yes = ask("Delete notes.md? It cannot be undone.", { danger: true });
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Delete notes.md?");
  press("Delete");
  await expect(yes).resolves.toBe(true);
  const no = ask("Restart the browser?");
  press("Cancel");
  await expect(no).resolves.toBe(false);
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
});

it("answers no to a question another one replaces", async () => {
  flushSync(() => root.render(createElement(ConfirmQuestions)));
  const first = ask("First?");
  const second = ask("Second?", { label: "Go" });
  await expect(first).resolves.toBe(false);
  press("Go");
  await expect(second).resolves.toBe(true);
});

it("asks with the system's box where the app is not drawn", async () => {
  vi.stubGlobal("confirm", vi.fn(() => true));
  await expect(askToConfirm("Sure?")).resolves.toBe(true);
});
