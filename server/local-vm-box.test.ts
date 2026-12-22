import { describe, expect, it, vi } from "vitest";

const admit = vi.fn(() => "ticket-for-this-bridge");
vi.mock("./bot-box/box.ts", () => ({
  BOX_DESKTOP_DIAL_SCRIPT: "/app/bot-box/desktop-dial.js",
  BOX_DESKTOP_PORT: 18081,
  botBox: { enabled: vi.fn(() => false), desktopDoor: vi.fn(() => ({ admit })) },
}));

import { botBox } from "./bot-box/box.ts";
import { containerComputerMcp, LOCAL_VM_IN_BOX_MESSAGE } from "./local-vm-box.ts";

describe("a bot's desktop and the bot box", () => {
  it("mounts the bridge itself while turns are not boxed", () => {
    vi.mocked(botBox.enabled).mockReturnValue(false);
    const connection = containerComputerMcp("podman");
    expect(connection.command).toBe(process.execPath);
    expect(connection.args).toContain("podman");
    expect(admit).not.toHaveBeenCalled();
  });

  it("gives a boxed engine a pipe to the door, and keeps the runtime and the control pair outside", () => {
    vi.mocked(botBox.enabled).mockReturnValue(true);
    const control = { url: "http://127.0.0.1:8799/api/internal/computer-control?botId=b1", token: "who-is-driving" };
    const connection = containerComputerMcp("podman", control);
    expect(connection).toEqual({
      command: process.execPath,
      args: ["/app/bot-box/desktop-dial.js", "18081"],
      env: { ELECTRON_RUN_AS_NODE: "1", OMB_DESKTOP_DOOR: "ticket-for-this-bridge" },
    });
    expect(JSON.stringify(connection)).not.toMatch(/podman|who-is-driving|computer-control/);
    const [bridge] = admit.mock.calls.at(-1)! as unknown as [{ args: string[]; env: Record<string, string> }];
    expect(bridge.args).toContain("podman");
    expect(bridge.env).toMatchObject({ OMB_CONTROL_URL: control.url, OMB_CONTROL_TOKEN: control.token });
  });

  it("refuses when the box is on and has no door", () => {
    vi.mocked(botBox.enabled).mockReturnValue(true);
    vi.mocked(botBox.desktopDoor).mockReturnValueOnce(null);
    expect(() => containerComputerMcp("docker")).toThrow(LOCAL_VM_IN_BOX_MESSAGE);
  });
});
