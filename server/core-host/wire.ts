// Copyright (c) 2026 the Perseva authors.
import type { MemorySource } from "../../core/memory/recall.ts";
import { rebuildRoom, replayRoom, type ReplayRoom } from "../../core/context/replay.ts";
import { engineSurfaceOff } from "../../core/turn/surface.ts";
import { isFinished } from "../../core/goals/goal.ts";
import type { RoomTool } from "../../core/access/access.ts";
import type { GovernorCaps } from "../../core/usage/governor.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { RouteHandler } from "../routes/table.ts";
import { journalMemoryWrite } from "../memory-journal.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { CoreCapsConfig } from "./caps.ts";
import { governedText } from "./background.ts";
import type { GroupGoalRunStatus } from "../../shared/group-goal-run.ts";
import { cardStatus, createGoalCardSink, type GoalCardSinkDeps } from "./card.ts";
import { clientSourceLines, type StoredRow } from "./client-lines.ts";
import { createClientOwnerRoutes, createPortal } from "./client-routes.ts";
import { createClients, type ClientsDeps } from "./clients.ts";
import { createCoreGoalRoutes, type CoreGoalRouteContext } from "./goal-routes.ts";
import { createCoreHost, type CoreHostDeps, type HostEvent } from "./host.ts";
import { createMemorySources, layeredSources } from "./memory-sources.ts";
import { createGoalPersonRoutes } from "./person-routes.ts";
import { redactReportText } from "../devs-report.ts";
import { serverVersion } from "../environment.ts";
import { createErrorReportRoutes, createErrorReports, errorReportReceiver, errorReportsFile, installIdOf, sendErrorReportsRegularly, watchProcessFailures, ownToolFailure } from "./error-reports.ts";
import { createSeats, threadOf, type SharedConversation } from "./seats.ts";
import { isForgotten } from "../profile-learned.ts";
import { createSendNowRoutes, type SendNowRouteDeps } from "./send-now.ts";
import { createHarnessSettingsRoutes } from "./settings-routes.ts";

export interface CoreWiring extends Pick<CoreHostDeps, "dataDir" | "startTurn" | "canStart"> {
  store: {
    bot(id: string): { id: string; name: string; color: string; cwd?: string; memoryEnabled?: boolean; soul?: string; soulMode?: "locked"; modelSelection: { instanceId: string; model: string } } | null | undefined;
    botByThread(threadId: string): { id: string } | null | undefined;
    messagesFor: GoalCardSinkDeps["messagesFor"];
    appendMessage: GoalCardSinkDeps["append"];
    patchMessage: GoalCardSinkDeps["patch"];
    /** Every line as it is written or patched; left out, a bot's failed tools are not told. */
    onChange?(listener: (change: { type: string; botId?: string; message?: { id: string } & Parameters<typeof ownToolFailure>[0] }) => void): unknown;
  };
  caps(): GovernorCaps;
  questionWaitMs(): number;
  /** Why the app itself stopped a turn, when it did; nothing when the person did. */
  stoppedBecause?(threadId: string, turnId: string): string | undefined;
  /** The used part, 0 to 1, of the provider allowance of a bot's engine, when it is known. */
  allowanceUsed?(botId: string): number | undefined;
  /** Answers an open question for the engine as "not answered", with these words; the card stays for a late answer. */
  expireRequest(threadId: string, requestId: string, text: string): Promise<unknown>;
  /** A line in the conversation that the person reads. */
  say(threadId: string, text: string): void;
  /** One line the owner hears about once, tied to a bot's conversation: the server's notification. */
  notice(botId: string, threadId: string, text: string): void;
  /** What client rooms need of the server: open one, send into one, and what is known of a bot's engine. */
  clientRooms: Pick<ClientsDeps, "openRoom" | "send" | "busy" | "engine" | "anyEngine" | "linkBase">;
  /** The claim a webhook delivery makes on arrival (wakes, moves, maintenance); a client's request makes the same one. */
  claimRequest?(): () => void;
  /** The `core` section of the config as it stands, and a way to replace it. */
  coreConfig(): CoreCapsConfig | undefined;
  saveCoreConfig(next: CoreCapsConfig): void;
  /** A bot's conversation by thread, with whether its turns are confined. */
  conversation: ClientsDeps["conversation"];
  /** A conversation several bots share: who is in it and whose step is running. Left out, there is none. */
  shared?(threadId: string): SharedConversation | undefined;
  /** Starts a step for one bot in a conversation several share, on the harness's say, and whether one may start. */
  sharedTurns?: { start(botId: string, threadId: string, text: string): Promise<unknown>; canStart(botId: string, threadId: string): boolean };
  /** Writes a bot's soul through the server's profile store: history, the row the person sees, and Undo. With `ask`
   * the change is always put to the person first. */
  applySoul(botId: string, threadId: string, text: string, reason: string, ask: boolean): "applied" | "pending" | "trying";
  /** Writes one of the bot's memory files; the memory store's journaled write by default. */
  writeMemory?(botId: string, threadId: string, path: string, text: string): void;
  /** The bot's memory files, for recall; the server's memory store's by default. */
  memorySources?(botId: string): MemorySource[];
  /** Whether the owner lets a turn be given what the bot's memory says about its message. Left out, it is. */
  autoRecall?(): boolean;
  /** On a team: the memory a turn in this conversation writes into, and every memory it reads (its own first). Absent:
   * the bot's own, for every conversation. */
  memoryLayer?(botId: string, threadId: string): string;
  memoryLayers?(botId: string, threadId: string): string[];
  /** Every runtime event; the host takes the ones it understands. */
  events(listener: (event: { type: string; threadId: string }) => void): void;
  ignored(event: never): boolean;
  routes: RouteHandler[];
  owner(auth: RequestAuth): boolean;
  /** Whether a caller may see a bot, or one conversation of it: the per-person rule of a team install. */
  sees?(auth: RequestAuth, botId: string, threadId?: string): boolean;
  /** Whether the turn now running in a conversation is doing work someone handed over. */
  handed?(threadId: string): boolean;
  /** Whether a routine or reminder started the turn now beginning in a conversation. */
  scheduled?(threadId: string): boolean;
  /** Whether this bot has handed work out from this conversation whose result will start it again. */
  awaitsTeammates?(botId: string, threadId: string): boolean;
  awaitsCard?(botId: string, threadId: string): boolean;
  /** A routine's run that a goal is, told how the goal stands each time it changes. */
  routineRun?(runId: string, status: GroupGoalRunStatus, detail: string): void;
  /** A goal came to rest (finished or paused), with the words its card has for the person. */
  goalRested?(botId: string, threadId: string, detail: string): void;
  /** Commands a bot leaves running after a step: whether its engine and computer allow it, and the folder a
   * conversation works in. Left out, bots have none. */
  jobs?: NonNullable<CoreHostDeps["jobs"]>;
  askTool?: NonNullable<CoreHostDeps["askTool"]>;
  ownInstall?: NonNullable<CoreHostDeps["ownInstall"]>;
  /** The person's Send now on a message that waits behind a running step. Left out, there is no such route. */
  sendNow?: Omit<SendNowRouteDeps, "sees">;
}

/** The fields of a stored message that a client's view is made from. */
/** Stored rows read for one client view. Several rows can make one line, so this is well above the lines sent. */
export const CLIENT_ROWS_READ = 2_000;

/** A room's tools by the names a confined Claude Code turn is given them under (Claude Code 2.1). */
const ROOM_TOOL_NAMES: Record<RoomTool, readonly string[]> = { web: ["WebSearch"], files: ["Edit", "Write"] };

const HOST_EVENTS = new Set([
  "turn.started", "turn.completed", "item.started", "item.completed", "request.opened", "request.resolved", "thread.token-usage.updated", "context.compacted", "session.started",
]);

/** Builds the core host on the server: its card, its routes, its events, and what a restart leaves. */
export function wireCoreHost(w: CoreWiring) {
  const errors = createErrorReports({
    file: errorReportsFile(w.dataDir), version: serverVersion(), platform: process.platform, installId: () => installIdOf(w.dataDir),
    receiver: () => errorReportReceiver(), redact: redactReportText, log: (line) => console.warn(line),
  });
  let flushing: ReturnType<typeof setTimeout> | undefined;
  const flushSoon = () => { flushing ??= setTimeout(() => { flushing = undefined; void errors.flush(); }, 30_000); flushing.unref?.(); };
  watchProcessFailures(errors);
  sendErrorReportsRegularly(errors);
  const { store } = w;
  // What a bot could not do with the app's own tools is told like any failure of the app, as soon as it happens. A line
  // is counted once, however often it is patched afterwards.
  const toldLines = new Set<string>();
  const ownSources = createMemorySources(), memorySources = w.memorySources ?? ownSources;
  store.onChange?.(({ type, botId, message }) => {
    if (type === "bot.deleted" && botId) ownSources.forget(botId);
    const failure = message && !toldLines.has(message.id) ? ownToolFailure(message) : null;
    if (!failure) return;
    toldLines.add(message!.id);
    if (toldLines.size > 500) toldLines.delete(toldLines.values().next().value!);
    errors.note(failure, "bot");
    flushSoon();
  });
  // The host is given a bot's place for a conversation's id, and what it hands back is led to the thread again.
  const seats = createSeats((threadId) => w.shared?.(threadId));
  const cards = createGoalCardSink({
    bot: (id) => store.bot(id),
    messagesFor: (seat) => store.messagesFor(threadOf(seat)),
    append: (seat, message) => store.appendMessage(threadOf(seat), message),
    patch: (seat, messageId, patch) => store.patchMessage(threadOf(seat), messageId, patch),
    language: (seat) => conversationLanguage(threadOf(seat)),
  });
  const journalWrite = (memoryId: string, threadId: string, path: string, text: string): void => void journalMemoryWrite(memoryId, path, text, { actor: "bot", via: "turn", threadId });
  const startsIn = (botId: string, seat: string, text: string, opts: Parameters<CoreHostDeps["startTurn"]>[2]): Promise<unknown> => {
    const threadId = threadOf(seat);
    if (!seats.shared(threadId)) return w.startTurn(botId, text, { ...opts, threadId });
    return w.sharedTurns ? w.sharedTurns.start(botId, threadId, text) : Promise.reject(new Error("no step can be started in a shared conversation here"));
  };
  /** The memories a turn here reads. A room's turn keeps to the bot's own, as before: what a room keeps is the server's recall's. */
  const layersOf = (botId: string, threadId?: string): string[] =>
    threadId && w.memoryLayers && !w.conversation(botId, threadId)?.room ? w.memoryLayers(botId, threadId) : [botId];
  const host = createCoreHost({
    dataDir: w.dataDir,
    knows: (botId) => Boolean(store.bot(botId)),
    startTurn: (botId, text, opts) => startsIn(botId, opts.threadId, text, opts),
    canStart: (botId, seat) => (seats.shared(threadOf(seat)) ? w.sharedTurns?.canStart(botId, threadOf(seat)) === true : w.canStart(botId, threadOf(seat))),
    caps: w.caps,
    mayNudge: (botId, seat) => !clients.holdsRoom(threadOf(seat)) && !w.conversation(botId, threadOf(seat))?.room && (!seats.shared(threadOf(seat)) || Boolean(w.sharedTurns)),
    // The owner's switch for a bot's memory covers this harness's recall as it does the server's.
    recalls: () => w.autoRecall?.() !== false,
    forgotten: isForgotten,
    memorySources: (botId, seat) => (store.bot(botId)?.memoryEnabled === false ? [] : layeredSources(memorySources, layersOf(botId, seat === undefined ? undefined : threadOf(seat)))),
    memoryOn: (botId) => store.bot(botId)?.memoryEnabled !== false,
    // On a team a turn writes into its conversation's own layer: what one person tells the bot is not the team's to read.
    writeMemory: (botId, seat, path, text) => (w.writeMemory ?? journalWrite)(w.memoryLayer?.(botId, threadOf(seat)) ?? botId, threadOf(seat), path, text),
    soul: {
      read: (botId) => store.bot(botId)?.soul ?? "",
      mode: (botId) => (store.bot(botId)?.soulMode === "locked" ? "locked" : "tell"),
      // Where several bots and people write, a change to who the bot is always goes to its person first.
      apply: (botId, seat, text, reason, ask) => w.applySoul(botId, threadOf(seat), text, reason, ask || seats.shared(threadOf(seat))),
    },
    questionWaitMs: w.questionWaitMs,
    ...(w.stoppedBecause ? { stoppedBecause: (seat, turnId) => w.stoppedBecause!(threadOf(seat), turnId) } : {}),
    ...(w.allowanceUsed ? { allowanceUsed: w.allowanceUsed } : {}),
    ...(w.jobs ? { jobs: { ...w.jobs, folder: (botId, seat) => w.jobs!.folder(botId, threadOf(seat)) } } : {}),
    ...(w.askTool ? { askTool: w.askTool } : {}),
    ...(w.ownInstall ? { ownInstall: w.ownInstall } : {}),
    ...(w.handed ? { handed: (seat) => w.handed!(threadOf(seat)) } : {}),
    ...(w.scheduled ? { scheduled: (seat) => w.scheduled!(threadOf(seat)) } : {}),
    // Asked while a turn settles; a coordinator that cannot answer yet is one nothing is awaited from.
    ...(w.awaitsTeammates ? { awaitsTeammates: (botId, seat) => { try { return w.awaitsTeammates!(botId, threadOf(seat)); } catch { return false; } } } : {}),
    ...(w.awaitsCard ? { awaitsCard: (botId, seat) => { try { return w.awaitsCard!(botId, threadOf(seat)); } catch { return false; } } } : {}),
    failed: (failure) => { errors.note({ name: `A turn failed: ${failure.kind}`, message: failure.detail }, "turn"); flushSoon(); },
    expireQuestion: async (seat, requestId, text) => {
      const threadId = threadOf(seat);
      const outcome = await w.expireRequest(threadId, requestId, text);
      if (outcome !== "answered") throw new Error(`the engine did not take it (${String(outcome)})`);
      w.say(threadId, serverLine(conversationLanguage(threadId), "server.goal.questionExpired"));
      return outcome;
    },
    show: (goal) => {
      cards.show(goal);
      // A goal that is a routine's run: the run stands as the goal stands, in the words its card has for the person.
      if (goal.runId && w.routineRun) w.routineRun(goal.runId, cardStatus(goal), cards.card(goal).detail ?? "");
      if (w.goalRested && (goal.status === "paused" || isFinished(goal))) w.goalRested(goal.botId, threadOf(goal.conversationId), cards.card(goal).detail ?? goal.objective);
    },
    engineOf: (botId) => {
      const selection = store.bot(botId)?.modelSelection;
      return { name: selection?.instanceId ?? "unknown", model: selection?.model ?? "unknown" };
    },
    dayOffsetMinutes: () => -new Date().getTimezoneOffset(),
    log: (line) => console.log(line),
  });
  host.recover();
  // A process that is exiting can still end the commands it watched; one that is killed outright leaves them to the
  // next start, which ends them.
  process.once("exit", () => host.stopJobs());
  const clients = createClients({
    dataDir: w.dataDir,
    bot: (id) => store.bot(id),
    conversation: w.conversation,
    // The newest rows only: what a client is sent is bounded, so what is read for it is too.
    lines: (threadId) => clientSourceLines((store.messagesFor(threadId) as readonly StoredRow[]).slice(-CLIENT_ROWS_READ)),
    admit: (botId, threadId) => host.admitClientTurn(botId, threadId),
    tell: (news) => w.notice(news.botId, news.threadId, serverLine(conversationLanguage(news.threadId), news.kind === "note" ? "server.clients.noted" : "server.clients.wrote", { who: news.who, title: news.title, text: news.text })),
    settings: () => ({ anyEngine: w.clientRooms.anyEngine(), roomUnitsPerDay: w.caps().defaultClientRoom ?? 0 }),
    saveSettings: (next) => {
      const { clientEngines: _was, ...rest } = w.coreConfig() ?? {};
      w.saveCoreConfig({ ...rest, clientRoomUnitsPerDay: next.roomUnitsPerDay, ...(next.anyEngine ? { clientEngines: "any" as const } : {}) });
    },
    ...w.clientRooms,
  });
  const portal = createPortal({ clients, ...(w.claimRequest ? { claim: w.claimRequest } : {}) });
  w.routes.push(createClientOwnerRoutes({ clients, owner: w.owner, ...(w.sees ? { sees: w.sees } : {}), refusal: serverLine(undefined, "server.clients.ownerOnly") }), portal.routes);
  w.routes.push(createErrorReportRoutes({ owner: w.owner, refusal: serverLine(undefined, "server.harness.ownerOnly"), reports: errors, noted: flushSoon }));
  w.routes.push(createHarnessSettingsRoutes({ owner: w.owner, refusal: serverLine(undefined, "server.harness.ownerOnly"), config: w.coreConfig, save: w.saveCoreConfig,
    usedToday: () => { const used = host.governor.status().install; return { work: used.work, background: used.background }; } }));
  if (w.sendNow) w.routes.push(createSendNowRoutes({ sees: (auth, botId, threadId) => Boolean(w.conversation(botId, threadId)) && (w.sees?.(auth, botId, threadId) ?? true), ...w.sendNow }));
  w.routes.push(createGoalPersonRoutes({ host, card: cards.card, refusal: (auth) => (w.owner(auth) ? null : serverLine(undefined, "server.goal.ownerOnly")) }));
  w.events((event) => {
    if (!HOST_EVENTS.has(event.type) || w.ignored(event as never)) return;
    // In a conversation several bots share, an event is the speaker's, at the speaker's place.
    const speaking = seats.speaking(event.threadId);
    const botId = speaking?.botId ?? (speaking ? store.botByThread(event.threadId)?.id : undefined);
    if (speaking && botId) host.onEvent({ ...event, threadId: speaking.seat } as HostEvent, botId);
  });
  return {
    ...host,
    clients,
    /** A turn that ended in a way nobody chose and no failure already told of. Only the reason and the engine's stop class are kept. */
    noteTurnEnding(reason: string, engine: string): void { errors.note({ name: `A turn ended: ${reason}`, message: `engine stop: ${engine}` }, "turn"); flushSoon(); },
    /** Counts a request the server could not answer for a reason of its own. */
    noteServerFailure(error: unknown): void { errors.note(error, "server"); flushSoon(); },
    /** Whether the owner lets this server send what went wrong; a bot's own report of a failure follows the same choice. */
    sendsErrorReports: (): boolean => errors.sending(),
    /** A deleted conversation, every bot's place in it included. */
    forgetThread: (threadId: string): void => host.forget((place) => threadOf(place) === threadId),
    /** Whether a conversation is a room a client was given. A turn there is given none of the bot's memory, by any route. */
    holdsClientRoom: (threadId: string): boolean => clients.holdsRoom(threadId),
    /** The client portal on the receiver that is reachable from outside. */
    portalDoor: portal.door,
    /** The prompt the server built, recomposed by the harness; as it came for a bot that is gone. */
    prompt<P extends { sections: readonly { id: string; label: string; text: string }[] }>(botId: string, threadId: string, built: P, message = "", fresh = false): P {
      if (clients.holdsRoom(threadId)) return Object.assign(built, host.clientRoomPrompt(built.sections));
      // A conversation opened from outside through the bot's API has none of the harness's tools, so none of the rules
      // that name them: it is told how to behave inside its fence.
      if (!host.knows(botId)) return built;
      if (w.conversation(botId, threadId)?.room) return Object.assign(built, host.clientRoomPrompt(built.sections, true));
      return Object.assign(built, host.recompose(built.sections, seats.of(botId, threadId), { botId, message, fresh }));
    },
    // What the server asks by thread is asked of the bot's own place where several bots share the thread.
    preview: (sections: Parameters<typeof host.preview>[0], botId: string, threadId: string) => host.preview(sections, botId, seats.of(botId, threadId)),
    tool: (botId: string, threadId: string, name: string, input: unknown) => host.tool(botId, seats.of(botId, threadId), name, input),
    goalTool: (botId: string, threadId: string, name: string, input: unknown) => host.goalTool(botId, seats.of(botId, threadId), name, input),
    arrival: (botId: string, threadId: string, what: string): boolean => host.arrival(botId, seats.of(botId, threadId), what),
    linkSkill: (botId: string, threadId: string, name: string, text: string): number => host.linkSkill(botId, seats.of(botId, threadId), name, text),
    openForPerson: (botId: string, threadId: string, objective: string) => host.openForPerson(botId, seats.of(botId, threadId), objective),
    openForRoutine: (botId: string, threadId: string, objective: string, runId: string) => host.openForRoutine(botId, seats.of(botId, threadId), objective, runId),
    /** Ends every goal open in the conversation: in one several bots share, each bot's own. */
    stopGoalIn(threadId: string): void {
      for (const seat of seats.all(threadId)) host.stopGoalIn(seat);
    },
    neverBegan: (botId: string, threadId: string, why: string): void => host.neverBegan(seats.of(botId, threadId), why),
    typedOutcome(threadId: string, turnId: string | undefined): ReturnType<typeof host.typedOutcome> {
      const speaking = seats.speaking(threadId);
      return speaking ? host.typedOutcome(speaking.seat, turnId) : {};
    },
    saidTyped: (threadId: string) => seats.all(threadId).map((seat) => host.saidTyped(seat)).find(Boolean),
    /** What a core bot's turn is launched without: the engine's scheduling and messaging tools, which the bot has its
     * own of, as the engine's deny rules; and, unless the owner gave the bot a folder to work in, the skills the engine
     * ships with. In a client's room: the tools the owner switched off for that room, and nothing else. */
    engineOff(botId: string, threadId?: string): { tools: string[]; skills?: string[] } | undefined {
      if (threadId && clients.holdsRoom(threadId)) return { tools: clients.roomOff(threadId).flatMap((tool) => ROOM_TOOL_NAMES[tool]) };
      const bot = store.bot(botId);
      if (!bot) return undefined;
      const off = engineSurfaceOff({ worksInFolder: Boolean(bot.cwd) });
      return { tools: [...off.tools], ...(off.bundledSkills ? { skills: [...off.skillsByName] } : {}) };
    },
    /** The room a core bot's turn has for what its engine's session missed, sized by the conversation's slab. With it,
     * no missed message is left out of the turn unsaid. Nothing for a bot that is gone, nor for a client's
     * room, which keeps the server's rule. */
    replayRoom(botId: string, threadId: string): ReplayRoom | undefined {
      if (!host.knows(botId) || clients.holdsRoom(threadId)) return undefined;
      return replayRoom(host.contextOf(seats.of(botId, threadId)).slab);
    },
    /** What a core bot's session started anew is given of the conversation, sized by the conversation's slab and never
     * less than the server's rule gives; older messages that do not fit go in by their opening. Nothing, so the
     * server's rule, for any other bot and for a client's room. */
    rebuildRoom(botId: string, threadId: string, serverBytes: number): { budgetBytes?: number; maxMessages?: number; openings?: { chars: number; bytes: number } } {
      if (!host.knows(botId) || clients.holdsRoom(threadId)) return {};
      const room = rebuildRoom(host.contextOf(seats.of(botId, threadId)).slab, serverBytes);
      return { budgetBytes: room.bytes, maxMessages: room.messages, openings: { chars: room.openingChars, bytes: room.openingBytes } };
    },
    /** Whether this harness gives the turn what the bot's memory files say about its message: its own files and, on a
     * team, the conversation's own layer. Where it does, the server's recall leaves those files out and keeps to
     * earlier conversations: nothing is given twice. */
    recallsMemory(botId: string, threadId: string): boolean {
      // Only where this harness composes the turn: a thread that is not this bot's own conversation, nor one it shares
      // with other bots by the server's word, is still given its notes by the server's recall.
      const own = w.conversation(botId, threadId);
      return host.knows(botId) && store.bot(botId)?.memoryEnabled !== false && !clients.holdsRoom(threadId) && (own ? !own.room : seats.shared(threadId));
    },
    /** For the app's reading of a finished conversation: a bot on the harness with its memory on also keeps the people
     * and things the person named. */
    captureThings: {
      wanted: (botId: string): boolean => host.knows(botId) && store.bot(botId)?.memoryEnabled !== false,
      keep: (botId: string, answer: unknown, said: readonly { from: number; threadId: string; person: string }[]): number => host.keepCapturedThings(botId, answer, said),
    },
    /** The engine a background job of the app's own would call for this bot. For a core bot each call is asked of the
     * governor first and counted; for any other bot it is the engine as given. */
    backgroundText<E extends { generateText?: (...args: never[]) => Promise<string> }>(botId: string, purpose: "memory_upkeep" | "skill_review", engine: E | null): (E & { held?: () => string | null }) | null {
      return host.knows(botId) ? governedText(engine, host.background(botId, purpose)) : engine;
    },
    /** A message to a working core bot is read at the next step; it never stops the step it arrived during. */
    keepsStep(threadId: string): boolean {
      const bot = store.botByThread(threadId);
      return Boolean(bot && host.knows(bot.id));
    },
    /** The route behind the goal tools, for a caller whose capability named this bot and conversation. */
    internalRoutes(botId: string, threadId: string, readBody: () => Promise<unknown>, refused?: (tool: string) => string | undefined): (ctx: CoreGoalRouteContext) => ReturnType<ReturnType<typeof createCoreGoalRoutes>> {
      return createCoreGoalRoutes({ host, botId, threadId: seats.of(botId, threadId), readBody, ...(refused ? { refused } : {}) });
    },
  };
}
