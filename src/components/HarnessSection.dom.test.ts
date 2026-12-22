// @vitest-environment happy-dom
// Copyright (c) 2026 the Perseva authors.
import { createElement } from "react";
import { act as reactAct } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CoreCapsConfig } from "../../server/core-host/caps.ts";
import { createHarnessSettingsRoutes } from "../../server/core-host/settings-routes.ts";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  return { ...actual, api: (...args: unknown[]) => fx.api(...args) };
});

const { ApiError } = await import("@/state/store");
const { HarnessSection } = await import("./HarnessSection");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The real routes behind the app's request helper, so the page is tested against what the server does. */
function backend(start?: CoreCapsConfig) {
  const world = { config: start, owner: true, down: false, saves: [] as CoreCapsConfig[], used: { work: 1_250_000, background: 40_000 } };
  const route = createHarnessSettingsRoutes({
    owner: () => world.owner, refusal: "Only the owner can see or change the harness settings.",
    config: () => world.config, save: (next) => { world.config = next; world.saves.push(next); }, usedToday: () => world.used,
  });
  fx.api.mockImplementation(async (path: string, init: { method?: string; body?: string } = {}) => {
    if (world.down) throw new Error("The server is not answering.");
    let answer: { status: number; body: Record<string, unknown> } | undefined;
    await route({ req: {} as never, res: {} as never, url: new URL(`http://localhost${path}`), path, method: init.method ?? "GET", auth: {} as never,
      json: ((_res: unknown, status: number, body: Record<string, unknown>) => { answer = { status, body }; }) as never, readBody: (async () => (init.body ? JSON.parse(init.body) : null)) as never });
    if (!answer) throw new ApiError("Not found.", 404, {});
    if (answer.status >= 400) throw new ApiError(String(answer.body.error), answer.status, answer.body);
    return answer.body;
  });
  return world;
}

let host: HTMLDivElement;
let root: Root;
const settle = async () => { for (let i = 0; i < 6; i++) await reactAct(async () => { await Promise.resolve(); }); };
async function page() {
  await reactAct(async () => { root.render(createElement(HarnessSection)); });
  await settle();
}
const field = (name: string) => host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
/** Types into a field as a person does and leaves it, which is when it is saved. */
async function type(name: string, text: string) {
  const input = field(name);
  await reactAct(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await reactAct(async () => { input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
  await settle();
}

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await reactAct(async () => root.unmount());
  host.remove();
  fx.api.mockReset();
});

describe("Settings → Harness", () => {
  it("shows the three the owner sets with their defaults, what was used today, and what every bot does", async () => {
    backend();
    await page();
    expect(field("workUnitsPerDay").value).toBe("30000000");
    expect(field("backgroundUnitsPerDay").value).toBe("3000000");
    expect(field("questionWaitMinutes").value).toBe("30");
    const text = host.textContent ?? "";
    expect(text).toContain("Used today: 1,250,000 of 30,000,000");
    expect(text).toContain("Used today: 40,000 of 3,000,000");
    expect(text).toContain("Default: 30,000,000");
    const fixed = [...host.querySelectorAll("[data-harness-fixed] li")].map((item) => item.textContent);
    expect(fixed).toEqual([
      "A goal runs for up to 60 steps or 6 hours, then pauses for you to grant more.",
      "A goal that makes no progress for 3 steps in a row pauses and says so.",
      "After the app restarts, goals come back paused. Nothing runs until you resume it.",
      "A message you send never stops the step a bot is in. It is read when the step ends.",
      "A reply that promises later work with nothing arranged is followed up once.",
      "A bot may revise its own soul once a day, and you are shown each change. You can lock a bot's soul in its settings.",
      "A client's turn is given none of the bot's memory and no shell.",
    ]);
    // Every field says what it is to someone who cannot see it.
    for (const name of ["workUnitsPerDay", "backgroundUnitsPerDay", "questionWaitMinutes"]) expect(field(name).getAttribute("aria-label")).toBeTruthy();
  });

  it("saves a number when its field is left, shows what the server then holds, and keeps the rest of the section", async () => {
    const world = backend({ clientEngines: "any" });
    await page();
    await type("workUnitsPerDay", "5000000");
    expect(world.config).toEqual({ clientEngines: "any", workUnitsPerDay: 5_000_000 });
    expect(field("workUnitsPerDay").value).toBe("5000000");
    expect(host.textContent).toContain("Used today: 1,250,000 of 5,000,000");
    await type("questionWaitMinutes", "10");
    expect(world.config).toEqual({ clientEngines: "any", workUnitsPerDay: 5_000_000, questionWaitSeconds: 600 });
    expect(field("questionWaitMinutes").value).toBe("10");
  });

  it("offers learning as three choices, Auto until the owner picks another, and saves the one pressed", async () => {
    const world = backend({ clientEngines: "any" });
    await page();
    const row = () => host.querySelector("[data-harness-learning]")!;
    const choices = () => [...row().querySelectorAll<HTMLButtonElement>("[role=radio]")];
    const chosen = () => choices().filter((choice) => choice.getAttribute("aria-checked") === "true").map((choice) => choice.textContent);
    expect(row().querySelector("[role=radiogroup]")!.getAttribute("aria-label")).toBe("Learn from its own work");
    expect(choices().map((choice) => choice.textContent)).toEqual(["Auto", "Ask me", "Off"]);
    expect(chosen()).toEqual(["Auto"]);
    expect(row().textContent).toContain("Auto: a change is made and shown in the chat with Undo.");
    // Pressing the one already chosen saves nothing.
    await reactAct(async () => { choices()[0]!.click(); });
    await settle();
    expect(world.saves).toEqual([]);
    await reactAct(async () => { choices()[1]!.click(); });
    await settle();
    expect(world.config).toEqual({ clientEngines: "any", learning: "propose" });
    expect(chosen()).toEqual(["Ask me"]);
    expect(row().textContent).toContain("made only when you allow it");
    await reactAct(async () => { choices()[2]!.click(); });
    await settle();
    expect(world.config).toEqual({ clientEngines: "any", learning: "off" });
    expect(chosen()).toEqual(["Off"]);
  });

  it("puts back what was there, and saves nothing, for a number out of range, an empty field or no change", async () => {
    const world = backend();
    await page();
    await type("questionWaitMinutes", "0");
    expect(field("questionWaitMinutes").value).toBe("30");
    await type("questionWaitMinutes", "5000");
    expect(field("questionWaitMinutes").value).toBe("30");
    await type("workUnitsPerDay", "");
    expect(field("workUnitsPerDay").value).toBe("30000000");
    await type("workUnitsPerDay", "30000000");
    expect(world.saves).toEqual([]);
    // Letters never reach the field.
    await type("backgroundUnitsPerDay", "12abc");
    expect(world.config).toEqual({ backgroundUnitsPerDay: 12 });
  });

  it("says so when it cannot be read, and when a change is refused, and then shows what is true", async () => {
    const world = backend();
    world.down = true;
    await page();
    expect(host.querySelector("[data-harness-error]")?.textContent).toBe("Could not load the harness settings: The server is not answering.");
    expect(host.querySelector("input")).toBeNull();
    world.down = false;
    await reactAct(async () => { host.querySelector<HTMLButtonElement>("button")!.click(); });
    await settle();
    expect(host.querySelector("[data-harness-error]")).toBeNull();
    world.owner = false;
    await type("workUnitsPerDay", "7");
    expect(host.querySelector("[data-harness-failed]")?.textContent).toBe("Could not save: Only the owner can see or change the harness settings.");
    expect(world.saves).toEqual([]);
  });

  it("is worded from the language packs", async () => {
    backend();
    setLocale("de");
    await page();
    expect(host.textContent).toContain("Unbeaufsichtigte Arbeit pro Tag");
    expect(host.textContent).toContain("Heute verbraucht: 1.250.000 von 30.000.000");
    expect(host.textContent).toContain("Ein Ziel läuft bis zu 60 Schritte oder 6 Stunden");
  });
});
