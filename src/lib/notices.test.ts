import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EMPTY_ONBOARDING, type OnboardingStatus } from "@/lib/onboarding";
import { withTourReset } from "@/lib/guided-tour";
import { DESKTOP_NOTICES } from "../../electron/desktop-prefs.mjs";
import { dismissNotice, dismissNotices, GROK_MOVE_NOTICE, launchNotice, markLaunchNotice,
  nextNotice, noticeSeen, NOTICES, PHONE_UPDATE_NOTICE, phoneUpdateHint, SIMPLE_MODE_NOTICE, TWO_PLACES_NOTICE, type NoticeFacts } from "./notices";

let storage: Map<string, string>, session: Map<string, string>;
beforeEach(() => {
  storage = new Map(); session = new Map();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => session.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());

const record = (hintsSeen: string[] = []): OnboardingStatus => ({ ...EMPTY_ONBOARDING, completedAt: "2026-09-01", version: 1, hintsSeen });
const NOTHING: NoticeFacts = { [GROK_MOVE_NOTICE]: false, [PHONE_UPDATE_NOTICE]: false, [SIMPLE_MODE_NOTICE]: false, [TWO_PLACES_NOTICE]: false };
const facts = (due: Partial<NoticeFacts>): NoticeFacts => ({ ...NOTHING, ...due });
const EVERYTHING = facts(Object.fromEntries(NOTICES.map(id => [id, true])));
const none = () => false;
const A_NOTICE = "some-notice";

it("is one queue: the Grok Bot move, the phone update, the Simple mode popup, then bots in two places", () => {
  expect(NOTICES).toEqual([GROK_MOVE_NOTICE, PHONE_UPDATE_NOTICE, SIMPLE_MODE_NOTICE, TWO_PLACES_NOTICE]);
  const seen = new Set<string>(), shown: string[] = [];
  for (let next = nextNotice(EVERYTHING, id => seen.has(id)); next; next = nextNotice(EVERYTHING, id => seen.has(id))) { shown.push(next); seen.add(next); }
  expect(shown).toEqual([...NOTICES]);
  expect(nextNotice(NOTHING, none)).toBeNull();
  expect(GROK_MOVE_NOTICE).toBe("grok-move-2026-11");
});

it("waits while an earlier notice's answer is unknown, so a later one never shows first", () => {
  for (const id of NOTICES) {
    const later = NOTICES.slice(NOTICES.indexOf(id) + 1);
    expect(nextNotice({ ...EVERYTHING, [id]: null }, seen => !later.includes(seen as never) && seen !== id), id).toBeNull();
  }
  expect(nextNotice(facts({ [SIMPLE_MODE_NOTICE]: null, [TWO_PLACES_NOTICE]: true }), id => id === SIMPLE_MODE_NOTICE), "one already seen holds nothing").toBe(TWO_PLACES_NOTICE);
});

it("one notice a launch: the one it showed first may show again after a reload, and nothing follows it once it is closed", () => {
  const two = facts({ [SIMPLE_MODE_NOTICE]: true, [TWO_PLACES_NOTICE]: true });
  expect(nextNotice(two, none)).toBe(SIMPLE_MODE_NOTICE);
  expect(nextNotice(two, none, SIMPLE_MODE_NOTICE), "a reload while it is up").toBe(SIMPLE_MODE_NOTICE);
  expect(nextNotice(two, none, SIMPLE_MODE_NOTICE, true), "closed: nothing else this launch").toBeNull();
  expect(nextNotice(two, id => id === SIMPLE_MODE_NOTICE, SIMPLE_MODE_NOTICE), "seen for good: the next one waits for a later launch").toBeNull();
  expect(nextNotice(two, id => id === SIMPLE_MODE_NOTICE), "the next launch").toBe(TWO_PLACES_NOTICE);
  expect(nextNotice(facts({ [GROK_MOVE_NOTICE]: true, [TWO_PLACES_NOTICE]: true }), none, TWO_PLACES_NOTICE), "an earlier notice never takes a launch another took").toBe(TWO_PLACES_NOTICE);
  expect(nextNotice(facts({ [GROK_MOVE_NOTICE]: null, [TWO_PLACES_NOTICE]: true }), none, TWO_PLACES_NOTICE), "nor holds it back").toBe(TWO_PLACES_NOTICE);
  expect(nextNotice(two, none, null, true), "a closed notice with no launch kept").toBeNull();
});

it("the Grok Bot move is the one notice the desktop keeps for its every page", () => {
  expect(DESKTOP_NOTICES).toEqual([GROK_MOVE_NOTICE]);
});

it("a launch keeps the notice it showed first for the window's session; storage that throws keeps it for the page", () => {
  expect(launchNotice()).toBeNull();
  markLaunchNotice(SIMPLE_MODE_NOTICE); markLaunchNotice(TWO_PLACES_NOTICE);
  expect(launchNotice()).toBe(SIMPLE_MODE_NOTICE);
  expect(session.get("omb.launch.notice")).toBe(SIMPLE_MODE_NOTICE);
  session.set("omb.launch.notice", "something-else");
  expect(launchNotice(), "only a notice of the list").toBeNull();
  vi.stubGlobal("sessionStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
  markLaunchNotice(PHONE_UPDATE_NOTICE);
  expect(launchNotice()).toBe(PHONE_UPDATE_NOTICE);
});

it("a dismissal holds on this device at once and in the workspace record for good", () => {
  const seen = record(["tour.done"]);
  expect(dismissNotice(seen, A_NOTICE)).toEqual({ onboarding: { hintsSeen: ["tour.done", A_NOTICE] } });
  expect(storage.get(A_NOTICE)).toBe("1");
  expect(noticeSeen(record(), A_NOTICE)).toBe(true);
  storage.clear();
  expect(noticeSeen(record(), A_NOTICE)).toBe(false);
  expect(noticeSeen(record([A_NOTICE]), A_NOTICE)).toBe(true);
  expect(dismissNotice(record([A_NOTICE]), A_NOTICE)).toBeNull();
  expect(withTourReset(record(["another-notice", "another-notice:day-2", A_NOTICE, "tour.done"]))).toEqual(["another-notice", "another-notice:day-2", A_NOTICE]);
});

it("browser storage that throws still leaves the workspace record in charge", () => {
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
  expect(noticeSeen(record(), A_NOTICE)).toBe(false);
  expect(noticeSeen(record([A_NOTICE]), A_NOTICE)).toBe(true);
  expect(dismissNotice(record(), A_NOTICE)).toEqual({ onboarding: { hintsSeen: [A_NOTICE] } });
});

it("an Update Perseva on your phone dismissal is kept per phone, in short hints, all in one patch", () => {
  expect(phoneUpdateHint("0f8c2a41-1111-4222-8333-444455556666")).toBe("phone-app-update:0f8c2a41");
  expect(phoneUpdateHint("0f8c2a41-1111-4222-8333-444455556666").length).toBeLessThanOrEqual(60);
  const ids = [phoneUpdateHint("aaaaaaaa-1"), phoneUpdateHint("bbbbbbbb-2")];
  expect(dismissNotices(record(["star"]), ids)).toEqual({ onboarding: { hintsSeen: ["star", ...ids] } });
  for (const id of ids) expect(noticeSeen(undefined, id)).toBe(true);
  expect(dismissNotices(record(ids), ids), "nothing new").toBeNull();
  expect(dismissNotices(record([ids[0]!]), [...ids, ids[1]!])).toEqual({ onboarding: { hintsSeen: ids } });
});
