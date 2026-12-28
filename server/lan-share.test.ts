import { request, type Server } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { createLanShare } from "./lan-share.ts";
import { freePortBlock } from "./testing/ports.ts";

function ask(port: number, host: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const call = request({ host: "127.0.0.1", port, path: "/", headers: { host } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    call.on("error", reject);
    call.end();
  });
}

describe("the Wi-Fi share", () => {
  let share: ReturnType<typeof createLanShare> | null = null;
  afterEach(async () => { await share?.close(); share = null; });
  const make = (port: number, addresses: () => string[], attached: Server[] = []) =>
    createLanShare({ port, handle: async (_req, res) => { res.end("handled"); }, attach: (server) => attached.push(server), addresses });

  it("stays shut until it is switched on, then answers only a request that names the address it listens on", async () => {
    const port = await freePortBlock([0]);
    const attached: Server[] = [];
    share = make(port, () => ["127.0.0.1"], attached);
    await share.start();
    expect(share.state()).toEqual({ on: false, url: null, listening: [], error: null });
    await expect(ask(port, `127.0.0.1:${port}`)).rejects.toThrow();

    await share.apply(true);
    expect(attached).toHaveLength(1);
    expect(share.state()).toEqual({ on: true, url: `http://127.0.0.1:${port}`, listening: ["127.0.0.1"], error: null });
    expect(await ask(port, `127.0.0.1:${port}`)).toEqual({ status: 200, body: "handled" });
    for (const host of [`evil.example.com:${port}`, "127.0.0.1", `localhost:${port}`]) {
      const refused = await ask(port, host);
      expect(refused.status, host).toBe(421);
      expect(refused.body).not.toContain("handled");
    }

    await share.apply(false);
    expect(share.url()).toBeNull();
    await expect(ask(port, `127.0.0.1:${port}`)).rejects.toThrow();
  });

  it("waits for the main listener, and says why nothing listens", async () => {
    const port = await freePortBlock([0]);
    share = make(port, () => []);
    await share.apply(true);
    expect(share.state()).toEqual({ on: true, url: null, listening: [], error: null });
    await share.start();
    expect(share.state()).toEqual({ on: true, url: null, listening: [], error: "this computer has no address on a home or office network" });
  });

  it("follows the addresses this computer has", async () => {
    const port = await freePortBlock([0]);
    let addresses = ["127.0.0.1"];
    share = make(port, () => addresses);
    await share.start();
    await share.apply(true);
    expect(share.state().listening).toEqual(["127.0.0.1"]);
    addresses = [];
    await share.apply(true);
    expect(share.state().listening).toEqual([]);
    await expect(ask(port, `127.0.0.1:${port}`)).rejects.toThrow();
  });

  it("answers the desktop app's message with the state it applied, and ignores other messages", async () => {
    const port = await freePortBlock([0]);
    share = make(port, () => ["127.0.0.1"]);
    await share.start();
    expect(share.receive({ type: "perseva:tailnet-share" }, () => {})).toBe(false);
    const replied = new Promise<object>((resolve) => share!.receive({ type: "perseva:lan-share", on: true }, resolve));
    expect(await replied).toEqual({ type: "perseva:lan-share-state", on: true, url: `http://127.0.0.1:${port}`, listening: ["127.0.0.1"], error: null });
    const off = new Promise<object>((resolve) => share!.receive({ type: "perseva:lan-share", on: "yes" }, resolve));
    expect(await off).toMatchObject({ on: false, url: null });
  });
});
