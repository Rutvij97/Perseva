// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it, vi } from "vitest";

import { mountMcpServer } from "./codex-mcp-mount.ts";

const server = (env: Record<string, string>) => ({ command: "node", args: ["server.js"], env });
const envVarsOf = (args: string[], name: string) => JSON.parse(args.find((arg) => arg.startsWith(`mcp_servers.${name}.env_vars=`))!.slice(`mcp_servers.${name}.env_vars=`.length)) as string[];

describe("a server mounted into Codex", () => {
  it("gets its own variables by name, and the value never goes on the command line", () => {
    const args: string[] = [], env: Record<string, string | undefined> = {};
    mountMcpServer(args, env, "mail", server({ API_KEY: "mail-secret", REGION: "eu" }));
    expect(env).toEqual({ API_KEY: "mail-secret", REGION: "eu" });
    expect(envVarsOf(args, "mail")).toEqual(["API_KEY", "REGION"]);
    expect(args.join(" ")).not.toContain("mail-secret");
  });

  it("is never handed another server's value for a name they both use", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const args: string[] = [], env: Record<string, string | undefined> = {};
      mountMcpServer(args, env, "mail", server({ API_KEY: "mail-secret", REGION: "eu" }));
      mountMcpServer(args, env, "billing", server({ API_KEY: "billing-secret", REGION: "eu", LEDGER: "main" }), "auto", {}, new Set(), ["API_KEY", "HTTPS_PROXY"]);
      // The first server keeps its value; the second goes without the name, even where it was also to be forwarded.
      expect(env.API_KEY).toBe("mail-secret");
      expect(envVarsOf(args, "billing")).toEqual(["REGION", "LEDGER", "HTTPS_PROXY"]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("billing is started without API_KEY"));
      expect(warn.mock.calls.join(" ")).not.toContain("secret");
      // Another turn's environment is another matter: nothing is carried over from this one.
      const later: Record<string, string | undefined> = {};
      mountMcpServer([], later, "billing", server({ API_KEY: "billing-secret" }));
      expect(later.API_KEY).toBe("billing-secret");
    } finally {
      warn.mockRestore();
    }
  });
});
