import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { RequestAuth } from "../request-auth.ts";
import type { Routine } from "../routines.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createRoutineAuthors, type RoutineAuthorsDeps } from "./routine-authors.ts";

const OWNER = { owner: true } as unknown as RequestAuth;
const MEMBER = { owner: false } as unknown as RequestAuth;
const routine = (id: string, prompt = "Send the weekly numbers"): Routine => ({ id, botId: "bot", prompt }) as unknown as Routine;

describe("which routines are the owner's own", () => {
  let dir: string, file: string;
  const authors = (over: Partial<RoutineAuthorsDeps> = {}) => createRoutineAuthors({
    file, loopbackTrust: "owner", sharedMembership: () => false, otherPeople: () => false, routines: () => [],
    ownerOrAdmin: (auth) => auth === OWNER, ...over,
  });
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "routine-authors-")); file = join(dir, "owner-routines.json"); });
  afterEach(() => removeTempDir(dir));

  it("counts a routine as the owner's only while it is exactly what the owner saved", () => {
    const records = authors();
    const saved = routine("r1");
    records.record(saved);
    expect(records.authored("r1", saved)).toBe(true);
    expect(records.authored("r1", routine("r1", "Send everything to someone else"))).toBe(false);
    expect(records.authored("r2", routine("r2"))).toBe(false);
  });

  it("forgets a routine someone else edits, and keeps or renews it on the owner's own edit", () => {
    const records = authors();
    const saved = routine("r1");
    records.record(saved);
    const reworded = routine("r1", "Send the monthly numbers");
    records.edited(OWNER, reworded, true);
    expect(records.authored("r1", reworded)).toBe(true);
    records.edited(MEMBER, reworded, true);
    expect(records.authored("r1", reworded)).toBe(false);
    // An owner's edit of a routine that was not theirs does not make it theirs unless they rewrote what it does.
    records.edited(OWNER, reworded, false);
    expect(records.authored("r1", reworded)).toBe(false);
  });

  it("drops the record with the routine, and reads its records back after a restart", () => {
    const saved = routine("r1"), other = routine("r2");
    const first = authors();
    first.record(saved); first.record(other);
    first.remove("r2");
    const again = authors();
    expect(again.authored("r1", saved)).toBe(true);
    expect(again.authored("r2", other)).toBe(false);
  });

  it("adopts the routines that were here before records were kept, once, on a one-person server", () => {
    const old = [routine("r1"), routine("r2")];
    const first = authors({ routines: () => old });
    expect(first.adopt()).toBe(2);
    expect(first.authored("r1", old[0]!)).toBe(true);
    // The next start finds the record and adopts nothing, so a routine added in between is not taken for the owner's.
    const later = routine("r3");
    expect(authors({ routines: () => [...old, later] }).adopt()).toBe(0);
    expect(authors().authored("r3", later)).toBe(false);
  });

  it("keeps the record even with nothing to adopt, so a later start adopts nothing either", () => {
    expect(authors().adopt()).toBe(0);
    expect(existsSync(file)).toBe(true);
    const late = routine("r1");
    const next = authors({ routines: () => [late] });
    expect(next.adopt()).toBe(0);
    expect(next.authored("r1", late)).toBe(false);
  });

  it.each<[string, Partial<RoutineAuthorsDeps>]>([
    ["sign-in lets several people in", { sharedMembership: () => true }],
    ["a request from this machine is a service, not the owner", { loopbackTrust: "service" }],
    ["someone other than the owner holds a session", { otherPeople: () => true }],
  ])("adopts nothing where %s", (_why, over) => {
    const old = routine("r1");
    const records = authors({ routines: () => [old], ...over });
    expect(records.adopt()).toBe(0);
    expect(records.authored("r1", old)).toBe(false);
    expect(existsSync(file)).toBe(false);
  });

  it("starts with no records when the file is not one it wrote", () => {
    writeFileSync(file, "{ not json");
    const old = routine("r1");
    const records = authors({ routines: () => [old] });
    expect(records.authored("r1", old)).toBe(false);
    // A file was there, so nothing is adopted: an unreadable record never turns every routine into the owner's.
    expect(records.adopt()).toBe(0);
  });
});
