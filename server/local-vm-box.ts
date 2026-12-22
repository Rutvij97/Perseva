// A bot's desktop (the Local VM) is reached by a bridge that runs the container runtime. A boxed engine must never hold
// the runtime (its socket is root-equivalent with Docker, and the way out of the box with any of them), so when the bot
// box is on the bridge stays outside: the engine gets a pipe to the desktop door (bot-box/desktop-door.ts) with a ticket
// for exactly this bridge, and the who-is-driving pair never enters the box.
import { BOX_DESKTOP_DIAL_SCRIPT, BOX_DESKTOP_PORT, botBox } from "./bot-box/box.ts";
import {
  containerComputerMcp as mountContainerComputerMcp,
  type LocalVmTarget,
  SHARED_LOCAL_VM_TARGET,
} from "./container-computer.ts";

/** Said only when the box is on and its desktop door is not open, which a started box never is. */
export const LOCAL_VM_IN_BOX_MESSAGE =
  "The bot box is on but its door to the bot's desktop is not open";

type Runtime = Parameters<typeof mountContainerComputerMcp>[0];

/** Drop-in for containerComputerMcp: the bridge itself when turns are not boxed, the pipe to it when they are. */
export function containerComputerMcp(
  runtime: Runtime,
  control?: { url: string; token: string },
  target: LocalVmTarget = SHARED_LOCAL_VM_TARGET,
  asleep = false,
): ReturnType<typeof mountContainerComputerMcp> {
  const bridge = mountContainerComputerMcp(runtime, control, target, asleep);
  if (!botBox.enabled()) return bridge;
  const door = botBox.desktopDoor();
  if (!door) throw Object.assign(new Error(LOCAL_VM_IN_BOX_MESSAGE), { status: 409, code: "bot_box" });
  return {
    command: process.execPath,
    args: [BOX_DESKTOP_DIAL_SCRIPT, String(BOX_DESKTOP_PORT)],
    env: { ELECTRON_RUN_AS_NODE: "1", OMB_DESKTOP_DOOR: door.admit(bridge) },
  };
}
