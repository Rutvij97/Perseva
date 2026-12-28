import { describe, expect, it } from "vitest";
import { chatMcpEnvironment } from "./chat-mcp-tools.ts";

const source = { HOME: "/home/me", COMPOSIO_API_KEY: "saved-key", OPENAI_API_KEY: "provider-key", PSV_LICENSE_KEY: "operator" };

describe("chatMcpEnvironment", () => {
  it("leaves Perseva's own tool programs the environment they had", () => {
    const env = chatMcpEnvironment({ TOKEN: "t" }, source);
    expect(env).toMatchObject({ HOME: "/home/me", COMPOSIO_API_KEY: "saved-key", OPENAI_API_KEY: "provider-key", TOKEN: "t" });
    expect(env.PSV_LICENSE_KEY).toBeUndefined();
  });

  it("keeps the workspace's saved keys and provider keys out of a server the person added", () => {
    const env = chatMcpEnvironment({ TOKEN: "t" }, source, true);
    expect(env).toMatchObject({ HOME: "/home/me", TOKEN: "t" });
    expect(env.COMPOSIO_API_KEY).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.PSV_LICENSE_KEY).toBeUndefined();
  });

  it("still gives that server a key the person set on it", () => {
    expect(chatMcpEnvironment({ OPENAI_API_KEY: "its-own" }, source, true).OPENAI_API_KEY).toBe("its-own");
  });
});
