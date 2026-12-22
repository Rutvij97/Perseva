// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { manualClock, memoryFs } from "../testing/memory-ports.ts";
import { emptyAccess, invite } from "./access.ts";
import { openAccessStore } from "./store.ts";

const ports = { hash: (text: string) => `h${[...text].reverse().join("")}`.padEnd(30, "0"), newId: () => "id", newToken: () => "secret" };
const open = (fs = memoryFs()) => ({ fs, store: openAccessStore({ fs, clock: manualClock(), path: "clients.json", auditPath: "clients-audit.ndjson" }) });

describe("the access store", () => {
  it("starts empty and reads back what was saved after a restart", () => {
    const { fs, store } = open();
    expect(store.state()).toEqual(emptyAccess());
    const made = invite(store.state(), { email: "ana@client.test", botId: "b", conversationId: "c", room: true, choice: "view" }, 1, ports);
    if (!made.ok) throw new Error(made.message);
    store.save(made.state);
    expect(open(fs).store.state()).toEqual(made.state);
    expect(fs.files.get("clients.json")).not.toContain("secret");
  });

  it("a save that fails leaves what was there, in memory and on disk", () => {
    const { fs, store } = open();
    fs.failNextWrite();
    expect(() => store.save({ ...emptyAccess(), people: [{ key: "p", email: "a@b.test", invitedAt: 1 }] })).toThrow();
    expect(store.state()).toEqual(emptyAccess());
  });

  it("treats a damaged or foreign file as empty, and fills in a list that is missing", () => {
    const fs = memoryFs();
    fs.files.set("clients.json", "{ nope");
    expect(open(fs).store.state()).toEqual(emptyAccess());
    fs.files.set("clients.json", JSON.stringify({ version: 1, access: { people: [{ key: "p", email: "a@b.test", invitedAt: 1 }] } }));
    expect(open(fs).store.state()).toMatchObject({ people: [{ key: "p" }], shares: [], sessions: [], comments: [] });
    fs.files.set("clients.json", JSON.stringify({ version: 9, access: { people: [{ key: "p" }] } }));
    expect(open(fs).store.state()).toEqual(emptyAccess());
  });

  it("keeps an append-only record of what happened, and a record that cannot be written never fails the act", () => {
    const { fs, store } = open();
    store.audit({ what: "invited", person: "p_1", share: "s1" });
    store.audit({ what: "signed-in", person: "p_1" });
    expect(fs.files.get("clients-audit.ndjson")!.trim().split("\n").map((line) => JSON.parse(line).what)).toEqual(["invited", "signed-in"]);
    fs.failNextWrite();
    expect(() => store.audit({ what: "removed", person: "p_1" })).not.toThrow();
  });

  it("reads the record back newest first, up to a limit, skipping a line that was cut off", () => {
    const { fs, store } = open();
    for (const what of ["invited", "signed-in", "commented"]) store.audit({ what, person: "p_1" });
    fs.files.set("clients-audit.ndjson", fs.files.get("clients-audit.ndjson")! + '{"at":5,"what":"mess');
    expect(store.audited(10).map((line) => line.what)).toEqual(["commented", "signed-in", "invited"]);
    expect(store.audited(3).map((line) => line.what)).toEqual(["commented", "signed-in"]);
    expect(open().store.audited(10)).toEqual([]);
  });
});
