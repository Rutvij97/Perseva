import { describe, expect, it } from "vitest";
import { applyWorkspaceClientState, collectWorkspaceClientState } from "./workspace-backup-client";
import { SEND_KEY_KEY } from "./send-key";

function memory(values: Record<string, string>) {
  const entries = new Map(Object.entries(values));
  return { entries, getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value); }, removeItem: (key: string) => { entries.delete(key); } };
}

describe("full-backup browser state", () => {
  it("exports exact app drafts/preferences, never saved webhook credentials or auth/cache keys", () => {
    const storage = memory({ "psv-drafts": "draft", "psv-webhook-credentials": "private URL", "psv-skin": "daylight", "auth-token": "secret", "psv-connected-apps": "cached accounts", "psv-email-gate": "identity", "psv-pending-workspace-restore": "old" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "psv-drafts": "draft", "psv-skin": "daylight" });
  });

  it("replaces only allowlisted keys and clears old drafts absent from the backup", () => {
    const storage = memory({ "psv-drafts": "old", "psv-draft-attachments": "old attachment", "auth-token": "keep", "psv-webhook-credentials": "destination URL" });
    applyWorkspaceClientState({ "psv-drafts": "restored", "psv-show-threads": "false" }, storage);
    expect(Object.fromEntries(storage.entries)).toEqual({ "psv-drafts": "restored", "psv-show-threads": "false", "auth-token": "keep", "psv-webhook-credentials": "destination URL" });
  });

  it("carries the run card visibility choice in a workspace backup", () => {
    const storage = memory({ "psv-show-run-card": "0" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "psv-show-run-card": "0" });
    applyWorkspaceClientState({ "psv-show-run-card": "1" }, storage);
    expect(storage.getItem("psv-show-run-card")).toBe("1");
  });

  it("carries the send key choice in a workspace backup", () => {
    const storage = memory({ [SEND_KEY_KEY]: "mod-enter" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "psv-send-key": "mod-enter" });
    applyWorkspaceClientState({ "psv-send-key": "enter" }, storage);
    expect(storage.getItem(SEND_KEY_KEY)).toBe("enter");
  });

  it("carries the message color choice and leaves older backups opted out", () => {
    const storage = memory({ "psv-color-user-bubbles": "1" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "psv-color-user-bubbles": "1" });
    applyWorkspaceClientState({ "psv-color-user-bubbles": "0" }, storage);
    expect(storage.getItem("psv-color-user-bubbles")).toBe("0");
    applyWorkspaceClientState({}, storage);
    expect(storage.getItem("psv-color-user-bubbles")).toBeNull();
  });

  it("carries the chat width choice and clears it for older backups", () => {
    const storage = memory({ "psv-chat-width": "full" });
    expect(collectWorkspaceClientState(storage)).toEqual({ "psv-chat-width": "full" });
    applyWorkspaceClientState({ "psv-chat-width": "wide" }, storage);
    expect(storage.getItem("psv-chat-width")).toBe("wide");
    applyWorkspaceClientState({}, storage);
    expect(storage.getItem("psv-chat-width")).toBeNull();
  });

  it.each([null, [], { "auth-token": "injected" }, { "psv-webhook-credentials": "source URL" }, { "psv-drafts": 1 }])("rejects invalid client state before clearing anything (%j)", (value) => {
    const storage = memory({ "psv-drafts": "old", "auth-token": "keep" });
    expect(() => applyWorkspaceClientState(value, storage)).toThrow("Invalid backup browser state");
    expect(Object.fromEntries(storage.entries)).toEqual({ "psv-drafts": "old", "auth-token": "keep" });
  });

  it("rolls browser state back if restored values exceed storage quota", () => {
    const storage = memory({ "psv-drafts": "old", "psv-skin": "daylight", "auth-token": "keep" });
    const original = storage.setItem;
    storage.setItem = (key, value) => { if (value === "too large") throw new Error("quota"); original(key, value); };
    expect(() => applyWorkspaceClientState({ "psv-drafts": "too large" }, storage)).toThrow("quota");
    expect(Object.fromEntries(storage.entries)).toEqual({ "psv-drafts": "old", "psv-skin": "daylight", "auth-token": "keep" });
  });
});
