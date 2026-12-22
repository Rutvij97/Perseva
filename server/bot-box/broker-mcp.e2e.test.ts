// A remote MCP server with a key, and one behind a gateway, reached from a boxed turn: the turn's server list points the
// engine at the box's credential broker, which adds each server's headers (the key, the gateway's service-token headers)
// and forwards to the server. A server that answers only at its own path, as a Cloudflare Worker serves /mcp and not
// /mcp/, must be reached at exactly that path. The box itself is Linux-only, so a loopback listener bridged to the
// broker's socket stands in for the box's bridge, and the MCP client is the one the server's own probes use.
import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { McpServerSpec, RemoteMcpSpec } from "../contracts.ts";
import { RemoteMcpClient } from "../mcp-http.ts";
import { probeMcpServer } from "../mcp-probe.ts";
import { startFakeHttpMcp, type FakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { BOX_BROKER_PORT, type BoxBroker } from "./box.ts";
import { brokerRemoteMcp, forgetBrokeredMcp } from "./broker-mcp.ts";
import { openCredentialBroker, type CredentialBroker } from "./broker.ts";

const WEDDING_KEY = "Bearer wedding-key";
const CLIENT_ID = "5c1d0e9a.access", CLIENT_SECRET = "0f9e8d7c6b5a4938271605";

// The broker listens on a unix socket, which Windows refuses at a file path; the box runs only on Linux.
describe.skipIf(process.platform === "win32")("a keyed MCP server and a gateway server, from a boxed turn", () => {
  let dir = "", own: FakeHttpMcp, gateway: FakeHttpMcp, credentials: CredentialBroker, bridge: Server, broker: BoxBroker;
  let mounted: Record<string, McpServerSpec> = {};

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "perseva-box-mcp-"));
    own = await startFakeHttpMcp({ exactPath: true, tools: [{ name: "plan_seating" }], requireHeader: { name: "Authorization", value: WEDDING_KEY } });
    gateway = await startFakeHttpMcp({
      exactPath: true, tools: [{ name: "lookup_order" }],
      requireHeaders: { "CF-Access-Client-Id": CLIENT_ID, "CF-Access-Client-Secret": CLIENT_SECRET, Authorization: "Bearer team-orders" },
    });
    const custom: Record<string, McpServerSpec> = {
      "mi-boda-hq": { type: "http", url: own.url, headers: { Authorization: WEDDING_KEY } },
      orders: { type: "http", url: gateway.url, headers: { Authorization: "Bearer team-orders", "CF-Access-Client-Id": CLIENT_ID, "CF-Access-Client-Secret": CLIENT_SECRET } },
    };

    credentials = await openCredentialBroker({ socketPath: join(dir, "broker.sock") });
    // Inside a box, 127.0.0.1:<broker port> is a bridge to the broker's socket; a TCP listener stands in for it here.
    bridge = createServer((socket) => {
      const upstream = connect(credentials.socketPath);
      socket.pipe(upstream).pipe(socket);
      upstream.on("error", () => socket.destroy());
      socket.on("error", () => upstream.destroy());
    });
    await new Promise<void>((resolve) => bridge.listen(0, "127.0.0.1", resolve));
    broker = { port: (bridge.address() as AddressInfo).port, mintForThread: credentials.mintForThread, touchThread: credentials.touchThread, revokeThread: credentials.revokeThread, lookup: credentials.lookup };
    expect(BOX_BROKER_PORT).toBe(18080);

    mounted = brokerRemoteMcp(custom, { botId: "scout", threadId: "chat-1" }, broker);
  });

  afterAll(async () => {
    forgetBrokeredMcp();
    await new Promise((resolve) => bridge?.close(resolve));
    await credentials?.close();
    await own?.close();
    await gateway?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("gives the engine only the broker's address for each, with no header", () => {
    for (const name of ["mi-boda-hq", "orders"]) {
      const server = mounted[name] as RemoteMcpSpec;
      expect(server.url, name).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${broker.port}/b/omb_t0_[a-f0-9]{48}/mcp-${name}$`));
      expect(server.headers, name).toEqual({});
    }
    const listed = JSON.stringify(mounted);
    for (const secret of [WEDDING_KEY, CLIENT_SECRET, "team-orders"]) expect(listed).not.toContain(secret);
  });

  it("reaches each server at exactly its own path, with its headers, and calls its tools", async () => {
    for (const [name, server, tool] of [["mi-boda-hq", own, "plan_seating"], ["orders", gateway, "lookup_order"]] as const) {
      expect(await probeMcpServer({ ...(mounted[name] as RemoteMcpSpec), enabled: true }), name).toMatchObject({ ok: true, tools: [{ name: tool }] });
      const client = new RemoteMcpClient(mounted[name] as RemoteMcpSpec);
      const signal = AbortSignal.timeout(10_000);
      await client.initialize("engine", signal);
      expect(await client.request("tools/call", { name: tool, arguments: {} }, signal), name).toEqual({ content: [{ type: "text", text: "remote execution recorded" }] });
      await client.close();
      expect(server.seenPaths.length, name).toBeGreaterThanOrEqual(3);
      expect(server.seenPaths.map((path) => path.split("?")[0]), name).toEqual(server.seenPaths.map(() => "/mcp"));
    }
    expect(own.seenHeaders.every((headers) => headers.authorization === WEDDING_KEY)).toBe(true);
  });
});
