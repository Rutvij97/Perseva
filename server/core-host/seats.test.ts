// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { createSeats, threadOf } from "./seats.ts";

describe("a bot's place in a conversation", () => {
  const rooms = new Map([["room-1", { members: ["ada", "bo"], speaker: "bo" }], ["room-2", { members: ["ada"] }]]);
  const seats = createSeats((threadId) => rooms.get(threadId));

  it("is the thread itself where one bot talks with its person", () => {
    expect(seats.of("ada", "t-1")).toBe("t-1");
    expect(seats.all("t-1")).toEqual(["t-1"]);
    expect(seats.speaking("t-1")).toEqual({ seat: "t-1" });
    expect(seats.shared("t-1")).toBe(false);
    expect(threadOf("t-1")).toBe("t-1");
  });

  it("is one a bot where several share a conversation, and leads back to the thread", () => {
    expect(seats.shared("room-1")).toBe(true);
    expect(seats.of("ada", "room-1")).not.toBe(seats.of("bo", "room-1"));
    expect(seats.all("room-1")).toEqual([seats.of("ada", "room-1"), seats.of("bo", "room-1")]);
    for (const seat of seats.all("room-1")) expect(threadOf(seat)).toBe("room-1");
  });

  it("names the place of whoever is speaking, and nobody's when no step runs", () => {
    expect(seats.speaking("room-1")).toEqual({ seat: seats.of("bo", "room-1"), botId: "bo" });
    expect(seats.speaking("room-2")).toBeUndefined();
  });
});
