import { describe, expect, it } from "vitest";
import { createCloudLendingTurns } from "./cloud-lending-turns.ts";

const OWNER = "p_owner";
const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const own = { id: "m1", role: "user", sender: { id: OWNER } };

function lending({ lines = [own] as Record<string, unknown>[], room = false, starter = undefined as string | undefined, openedBy = undefined as object | undefined,
  request = { messageId: "m1", generations: new Set(["g1"]) } as { messageId?: string; generations: Set<string>; origin?: unknown; automation?: string } } = {}) {
  let opened = openedBy;
  const host = createCloudLendingTurns({
    store: {
      groupByThread: () => (room ? { threadId: "t1" } : undefined),
      messagesFor: () => lines,
      botByThread: () => ({ id: "b1" }),
      taskByThread: () => ({ threadId: "t1", ...(opened ? { openedBy: opened } : {}) }),
      setTaskOpenedBy: (_botId: string, _threadId: string, next: object) => { opened = next; return null; },
    } as never,
    directRequest: () => request as never,
    threadStarter: () => starter,
    ownerPerson: (person) => person === OWNER,
    cardAnswerer: () => undefined,
    activeRoutineRun: () => null,
    ownerStartedRun: () => false,
    routineRunIsOwners: () => false,
    routines: () => null,
    routineAuthors: null,
  });
  if (room) host.roomTurnStarted("g1", { requestMessageId: "m1", cancelled: false } as never);
  return { host, opened: () => opened };
}

const handedIn = { id: "m1", role: "user", peerAsk: { botId: "b2" } };
const webhookPost = { id: "w1", role: "bot", webhookPost: true };

describe("who may use the lent computer (server/host/cloud-lending-turns.ts)", () => {
  const proven = { kind: "user" as const, request: "Tidy Downloads", person: OWNER, lends: true as const };
  const handedTurn = { messageId: undefined, generations: new Set(["g1"]), origin: proven };
  it("the owner's own clean line may; a guest's line, a guest beside it, a webhook's post or a routine's run may not", () => {
    expect(lending().host.cloudLendingRefusal(turn)).toBeNull();
    expect(lending({ lines: [{ id: "m1", role: "user", sender: { id: "p_guest" } }] }).host.cloudLendingRefusal(turn)).toBe("not-owner");
    expect(lending({ lines: [own, { id: "g1", role: "user", sender: { id: "p_guest" } }] }).host.cloudLendingRefusal(turn)).toBe("someone-else");
    expect(lending({ lines: [own, webhookPost] }).host.cloudLendingRefusal(turn)).toBe("someone-else");
    expect(lending({ lines: [handedIn] }).host.cloudLendingRefusal(turn)).toBe("not-owner");
    expect(lending({ request: { messageId: "m1", generations: new Set(["g1"]), automation: "schedule" } }).host.cloudLendingRefusal(turn)).toBe("not-owner");
  });
  it("a conversation someone else opened is theirs, whoever writes in it", () => {
    expect(lending({ starter: "p_guest" }).host.cloudLendingRefusal(turn)).toBe("someone-else");
    expect(lending({ starter: OWNER }).host.cloudLendingRefusal(turn)).toBeNull();
  });
  it("a thread a turn like that opened passes the opened-by-a-bot gate; anyone else's opening still shuts it", () => {
    const opened = { botId: "b2", name: "Two", at: 1 };
    expect(lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy: { ...opened, forOwner: true } }).host.cloudLendingRefusal(turn)).toBeNull();
    expect(lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy: opened }).host.cloudLendingRefusal(turn)).toBe("someone-else");
  });
  it("what a hand-off gets stops at the computer: the owner's phones take the owner's own conversation", () => {
    const openedBy = { botId: "b2", name: "Two", at: 1, forOwner: true };
    const handed = lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy }).host;
    expect(handed.cloudLendingRefusal(turn)).toBeNull();
    expect(handed.cloudOwnTurnRefusal(turn)).toBe("unproven");
    expect(lending().host.cloudOwnTurnRefusal(turn)).toBeNull();
  });
  it("a hand-in clears the record for good, and an unproven thread stays unproven", () => {
    const openedBy = { botId: "b2", name: "Two", at: 1, forOwner: true };
    const world = lending({ lines: [{ id: "brief", role: "bot" }], request: handedTurn, openedBy });
    world.host.handedInUnproven("t1");
    expect(world.opened()).toEqual({ botId: "b2", name: "Two", at: 1 });
    expect(world.host.cloudLendingRefusal(turn)).toBe("someone-else");
    const none = lending({ openedBy: { botId: "b2", name: "Two", at: 1 } });
    none.host.handedInUnproven("t1");
    expect(none.opened()).toEqual({ botId: "b2", name: "Two", at: 1 });
  });
  it("a room member turn acts for the line its run answers, while the run lasts", () => {
    const { host } = lending({ room: true });
    expect(host.cloudLendingRefusal(turn)).toBeNull();
    const run = host.roomRun("g1")!;
    host.roomTurnEnded(run);
    expect(host.roomRun("g1")).toBeUndefined();
    expect(host.cloudLendingRefusal(turn)).toBe("unproven");
  });
});
