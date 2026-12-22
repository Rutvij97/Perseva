// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import type { ClientPerson, ClientShare } from "@/lib/clients";
import { seenBy } from "./client-seen";

const share = (conversationId: string, seenAt?: number): ClientShare => ({ id: `${conversationId}-${seenAt ?? "never"}`, botId: "b", conversationId, room: false, showToolActivity: false, title: "", botName: "Sprout", notes: 0, ...(seenAt ? { seenAt } : {}) });
const person = (email: string, shares: ClientShare[], name?: string): ClientPerson => ({ key: email, email, ...(name ? { name } : {}), invitedAt: 1, shares, sessions: 0, linkWaiting: false });

describe("who a conversation is shared with, and when they read it", () => {
  it("names each client of this conversation once, the latest reader first, never-opened last", () => {
    const people = [
      person("zed@client.test", [share("t1")]),
      person("ana@client.test", [share("t1", 500), share("t1", 900), share("t2", 2_000)], "Ana Rao"),
      person("raj@other.test", [share("t1", 700)], "  "),
      person("eve@else.test", [share("t2", 100)]),
      person("abe@client.test", [share("t1")]),
    ];
    expect(seenBy(people, "t1")).toEqual([
      { who: "Ana Rao", seenAt: 900 },
      { who: "raj@other.test", seenAt: 700 },
      { who: "abe@client.test" },
      { who: "zed@client.test" },
    ]);
  });

  it("is empty for a conversation nobody shares", () => {
    expect(seenBy([person("ana@client.test", [share("t2", 5)])], "t1")).toEqual([]);
    expect(seenBy([], "t1")).toEqual([]);
  });
});
