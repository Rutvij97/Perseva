import { describe, expect, it } from "vitest";

import type { Bot } from "@/state/store";
import { duplicateBotAccess, duplicateBotProfile, restrictedCopyRequest } from "./bot-duplicate";

// Every copy leaves the saved New bot defaults out: their routines, skills, memory and access level are not the source's.
const COPY = { useDefaults: false };

describe("what a duplicated bot is created with", () => {
  it("asks for nothing when the source is not restricted", () => {
    expect(restrictedCopyRequest({})).toEqual(COPY);
    // "everyone" is the default audience, and allowed is the default for the helper model
    expect(restrictedCopyRequest({ visibility: "everyone", helperModel: true })).toEqual(COPY);
  });

  it("carries who may see the bot", () => {
    expect(restrictedCopyRequest({ visibility: "admins" })).toEqual({ ...COPY, visibility: "admins" });
    expect(restrictedCopyRequest({ visibility: { people: ["ada@example.test"] } })).toEqual({ ...COPY, visibility: { people: ["ada@example.test"] } });
  });

  it("carries the tool selection whenever the source has one, an empty one included", () => {
    const scope = { allow: ["native:read"], deny: ["native:bash"] };
    expect(restrictedCopyRequest({ toolScope: scope })).toEqual({ ...COPY, settings: { toolScope: scope } });
    expect(restrictedCopyRequest({ toolScope: { allow: [] } })).toEqual({ ...COPY, settings: { toolScope: { allow: [] } } });
  });

  it("keeps a copy off the helper model when its source is kept off it", () => {
    expect(restrictedCopyRequest({ helperModel: false })).toEqual({ ...COPY, settings: { helperModel: false } });
    // a value only a hand-edited bots.json could hold reads as never, as it does on the server
    for (const odd of ["false", 0, null]) {
      expect(restrictedCopyRequest({ helperModel: odd as unknown as boolean }), JSON.stringify(odd)).toEqual({ ...COPY, settings: { helperModel: false } });
    }
  });

  it("carries every restriction together, in the one request that creates the copy", () => {
    const source = { visibility: "admins" as const, toolScope: { allow: [] }, helperModel: false };
    expect(restrictedCopyRequest(source)).toEqual({ ...COPY, visibility: "admins", settings: { toolScope: { allow: [] }, helperModel: false } });
    // what the request body looks like on the wire
    expect(JSON.parse(JSON.stringify(restrictedCopyRequest(source)))).toEqual({ ...COPY, visibility: "admins", settings: { toolScope: { allow: [] }, helperModel: false } });
  });

  it("starts a copy with apps, the browser and servers as limited as its source's", () => {
    expect(restrictedCopyRequest({ composio: false, browser: false, mcpServers: ["docs"] })).toEqual({ ...COPY, settings: { composio: false, browser: false, mcpServers: ["docs"] } });
    expect(restrictedCopyRequest({ composio: true, browser: true, mcpServers: null })).toEqual(COPY);
    // Apps limited to a list start off: the list follows in its own request, and a failure there leaves them off.
    const scoped = { connectorScopes: { apps: { gmail: "read" as const } } };
    expect(restrictedCopyRequest(scoped)).toEqual({ ...COPY, settings: { composio: false } });
    expect(duplicateBotAccess(scoped)).toEqual({ ...scoped, composio: true });
    const tools = { composio: false, connectorTools: { gmail: { tools: ["GMAIL_FETCH_EMAILS"] } } };
    expect(restrictedCopyRequest(tools)).toEqual({ ...COPY, settings: { composio: false } });
    expect(duplicateBotAccess(tools)).toEqual({ connectorTools: tools.connectorTools });
    expect(duplicateBotAccess({})).toBeNull();
    expect(duplicateBotAccess({ composio: false })).toBeNull();
  });

  it("keeps a copy of a VPS bot on its source's own server, and on the default when the source has none", () => {
    const source = {
      id: "src", threadId: "t", name: "Rio", title: "", description: "", notifications: true, color: "green", unread: false,
      modelSelection: { instanceId: "codex", model: "default" }, messages: [],
      computer: "cloud", cloudBackend: "vps", autoStartVps: true, vpsAlias: "alpha-vps",
    } as Bot;
    expect(duplicateBotProfile(source)).toMatchObject({ name: "Rio copy", computer: "cloud", cloudBackend: "vps", autoStartVps: true, vpsAlias: "alpha-vps" });
    const { vpsAlias: _alias, ...onDefault } = source;
    expect(duplicateBotProfile(onDefault as Bot).vpsAlias).toBeUndefined();
  });
});
