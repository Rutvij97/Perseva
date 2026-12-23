// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { keepOnScreen } from "./keep-on-screen";

function box(width: number, height: number) {
  const element = document.createElement("div");
  Object.defineProperties(element, { offsetWidth: { value: width }, offsetHeight: { value: height } });
  element.getBoundingClientRect = () => new DOMRect(0, 0, width * 0.96, height * 0.96);
  return element;
}

it("stays whole inside the window, measured at the size it grows to", () => {
  const menu = box(200, 400);
  keepOnScreen(menu, { left: window.innerWidth, top: window.innerHeight });
  expect(menu.style.left).toBe(`${window.innerWidth - 208}px`);
  expect(menu.style.top).toBe(`${window.innerHeight - 408}px`);
});

it("opens at the point when there is room, and at the top edge when it is taller than the window", () => {
  const menu = box(200, 100);
  keepOnScreen(menu, { left: 40, top: 60 });
  expect([menu.style.left, menu.style.top]).toEqual(["40px", "60px"]);
  const tall = box(200, window.innerHeight + 50);
  keepOnScreen(tall, { left: 40, top: 60 });
  expect(tall.style.top).toBe("8px");
});
