// The PSV_* switches the harness gives the agents proxy, read into the profile agents-catalog.ts lists tools for.

/** Which tools a conversation is shown, the same on every one of its turns. Presentation only: the server still
 * authenticates and scopes every call. */
export interface CatalogProfile {
  skillAuthoring: boolean;
  sharedComputers: boolean;
  voiceNotes: boolean;
  /** A treg key or a Cloud plan's research credential is held and this bot's research switch is on: x_search is mounted.
   * Absent means off. */
  xResearch?: boolean;
  /** As xResearch, and research works for that credential (the person's treg key, or a plan whose relay has research
   * on): research_search, research_endpoint and research_call are mounted too. Absent means off. */
  research?: boolean;
  memoryEnabled?: boolean;
  /** The section's Chief of Staff; the server refuses Chief-only tools to every other bot. */
  chief: boolean;
  /** Only for Watcher's own tool. Never written into a schema: a list that names its bot can't share a prompt cache with other bots. */
  botId: string;
  /** The person's Perseva with a Chief's powers: its notification tools are mounted. */
  perseva?: boolean;
  /** A direct chat whose bot may pick where it works (Works on is not Off and no team computer is its own): select_computer
   * is mounted, and the harness refuses a pick on any turn but a person's own message. */
  computerSelection?: boolean;
  /** A room's thread: the wait tools are not mounted, since a room holds no wait. */
  room?: boolean;
  imageGeneration?: boolean;
  /** A cloud computer can be had here (Boat): the meeting tools are mounted. */
  meetings?: boolean;
  /** The bot's engine and computer let a command outlive the step that started it: run_command and job are mounted. */
  leavesCommands?: boolean;
}

/** Everything is off unless the harness says "1". */
export function catalogProfileFromEnv(env: NodeJS.ProcessEnv): CatalogProfile {
  return {
    skillAuthoring: env.PSV_SKILL_AUTHORING_ENABLED === "1",
    sharedComputers: env.PSV_SHARED_COMPUTERS_ENABLED === "1",
    voiceNotes: env.PSV_VOICE_NOTES === "1",
    xResearch: env.PSV_X_RESEARCH === "1",
    research: env.PSV_RESEARCH === "1",
    memoryEnabled: env.PSV_MEMORY_ENABLED !== "0",
    chief: env.PSV_CHIEF_OF_STAFF === "1",
    botId: env.PSV_BOT_ID ?? "",
    perseva: env.PSV_PERSEVA === "1",
    computerSelection: env.PSV_COMPUTER_SELECTION === "1",
    room: env.PSV_ROOM === "1",
    imageGeneration: env.PSV_IMAGE_GENERATION === "1",
    meetings: env.PSV_MEETINGS === "1",
    leavesCommands: env.PSV_LEAVES_COMMANDS === "1",
  };
}
