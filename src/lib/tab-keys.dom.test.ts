// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";

import { tabKeys } from "./tab-keys";

afterEach(() => { document.body.innerHTML = ""; });

function strip() {
  const list = document.createElement("div");
  list.setAttribute("role", "tablist");
  const chosen: string[] = [];
  for (const name of ["one", "two", "three"]) {
    const tab = document.createElement("button");
    tab.setAttribute("role", "tab");
    tab.textContent = name;
    tab.addEventListener("click", () => chosen.push(name));
    list.append(tab);
  }
  document.body.append(list);
  const press = (from: number, key: string) => {
    const target = list.children[from] as HTMLElement;
    target.focus();
    let stopped = false;
    tabKeys({ key, currentTarget: list, target, preventDefault: () => { stopped = true; } } as never);
    return stopped;
  };
  return { chosen, press, focused: () => document.activeElement?.textContent };
}

describe("the keys of a row of tabs", () => {
  it("move to the tab beside and choose it, wrapping at either end", () => {
    const { chosen, press, focused } = strip();
    expect(press(0, "ArrowRight")).toBe(true);
    expect(focused()).toBe("two");
    press(2, "ArrowRight");
    press(0, "ArrowLeft");
    expect(chosen).toEqual(["two", "one", "three"]);
  });

  it("go to the first and the last with Home and End, and leave every other key alone", () => {
    const { chosen, press } = strip();
    press(1, "End");
    press(1, "Home");
    expect(press(1, "a")).toBe(false);
    expect(press(0, "Home"), "already there").toBe(false);
    expect(chosen).toEqual(["three", "one"]);
  });
});
