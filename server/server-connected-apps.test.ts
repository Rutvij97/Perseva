import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { connectedAppsBrokerUrl, CONNECTED_APPS_FILE, startConnectedApps, startServerConnectedApps, stopServerConnectedApps, type ConnectedAppsOptions } from "./server-connected-apps.ts";
import { brokerAccess, connectionMode, connectorSetup, listToolkits, setManagedBrokerAccess } from "./composio.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const BROKER = "https://broker.example.test";
const OLD = "a".repeat(64);
const NEW = "b".repeat(64);
const NEWER = "c".repeat(64);

type Reply = Response | Error;
interface Call { method: string; path: string; authorization: string | null; body?: string }

/** A connected-apps service that answers each route from its own queue, the last reply repeating. */
function fakeBroker(routes: Record<string, Reply[]>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const key = `${method} ${url.pathname}`;
    calls.push({ method, path: url.pathname, authorization: new Headers(init?.headers).get("authorization"), ...(init?.body ? { body: String(init.body) } : {}) });
    const queue = routes[key];
    if (!queue?.length) throw new Error(`unexpected ${key}`);
    const reply = queue.length > 1 ? queue.shift()! : queue[0]!;
    if (reply instanceof Error) throw reply;
    return reply.clone();
  }) as typeof fetch;
  return { calls, fetchImpl, registrations: () => calls.filter((call) => call.path === "/v1/installations").length };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const registered = (token: string, installationId = `install-${token.slice(0, 4)}`) => json(201, { installationId, token });

let dataDir: string;
let timers: { run: () => void; ms: number }[];
let lines: string[];
let applied: ({ url: string; token: string } | null)[];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "perseva-connected-apps-"));
  timers = [];
  lines = [];
  applied = [];
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  stopServerConnectedApps();
  setManagedBrokerAccess(null);
  await removeTempDir(dataDir);
});

function start(fetchImpl: typeof fetch, over: Partial<ConnectedAppsOptions> = {}) {
  return startConnectedApps({
    dataDir,
    brokerUrl: BROKER,
    fetchImpl,
    // The server's wiring: the one managed path, as the desktop app's message reaches it.
    apply: (access) => {
      applied.push(access);
      setManagedBrokerAccess(access);
    },
    log: (line) => lines.push(line),
    random: () => 0.5,
    setTimer: (run, ms) => {
      timers.push({ run, ms });
      return {};
    },
    clearTimer: () => {},
    ...over,
  });
}

const file = () => join(dataDir, CONNECTED_APPS_FILE);
const stored = () => JSON.parse(readFileSync(file(), "utf8"));
function store(token: string, brokerUrl = BROKER, extra: Record<string, unknown> = {}) {
  writeFileSync(file(), JSON.stringify({ version: 1, brokerUrl, installationId: "install-old", token, ...extra }), { mode: 0o600 });
}

describe("a server's own connected-apps installation", () => {
  it("registers once when it has none, keeps the token in a private file and turns connected apps on", async () => {
    const broker = fakeBroker({ "POST /v1/installations": [registered(NEW, "install-new")] });
    expect(connectionMode({})).toBe("unavailable");
    await start(broker.fetchImpl).settled();

    expect(broker.registrations()).toBe(1);
    expect(stored()).toEqual({ version: 1, brokerUrl: BROKER, installationId: "install-new", token: NEW });
    if (process.platform !== "win32") expect(statSync(file()).mode & 0o777).toBe(0o600);
    expect(applied.at(-1)).toEqual({ url: BROKER, token: NEW });
    expect(connectionMode({})).toBe("managed");
    expect(connectorSetup({}, true)).toBe("ready");
    expect(timers).toEqual([]);
    expect(lines.join("\n")).not.toContain(NEW);
  });

  it("reuses the token on the volume: serves it at once, checks it with /v1/me and never registers again", async () => {
    store(OLD);
    const broker = fakeBroker({ "GET /v1/me": [json(200, { installationId: "install-old" })] });
    const apps = start(broker.fetchImpl);
    // Before the check answers.
    expect(connectionMode({})).toBe("managed");
    await apps.settled();

    expect(broker.calls).toEqual([{ method: "GET", path: "/v1/me", authorization: `Bearer ${OLD}` }]);
    expect(stored().token).toBe(OLD);
    expect(applied).toEqual([{ url: BROKER, token: OLD }]);
    expect(timers).toEqual([]);
  });

  it("registers again only when the service refuses the token (401), and replaces it on the volume", async () => {
    store(OLD);
    const broker = fakeBroker({
      "GET /v1/me": [json(401, { error: "unauthorized" })],
      "POST /v1/installations": [registered(NEW, "install-new")],
    });
    await start(broker.fetchImpl).settled();

    expect(broker.calls.map((call) => call.path)).toEqual(["/v1/me", "/v1/installations"]);
    expect(stored()).toMatchObject({ installationId: "install-new", token: NEW });
    expect(applied).toEqual([{ url: BROKER, token: OLD }, { url: BROKER, token: NEW }]);
    expect(connectionMode({})).toBe("managed");
  });

  it("keeps a held token through an outage of the check, so a broker hiccup never strands connected accounts", async () => {
    for (const outage of [json(503, { error: "service unavailable" }), json(429, { error: "slow down" }), new TypeError("fetch failed")]) {
      store(OLD);
      const broker = fakeBroker({ "GET /v1/me": [outage] });
      await start(broker.fetchImpl).settled();
      expect(broker.registrations()).toBe(0);
      expect(stored().token).toBe(OLD);
      expect(connectionMode({})).toBe("managed");
    }
    expect(timers).toEqual([]);
  });

  it("boots with the service down, never throws, and retries with backoff until it registers", async () => {
    const broker = fakeBroker({
      "POST /v1/installations": [
        new TypeError("fetch failed"),
        json(429, { error: "too many registration attempts" }),
        json(503, { error: "registration is temporarily closed" }),
        registered(NEW),
      ],
    });
    const apps = start(broker.fetchImpl);
    await apps.settled();
    expect(applied).toEqual([null]);
    expect(connectionMode({})).toBe("unavailable");
    expect(connectorSetup({}, true)).toBe("service-unavailable");
    expect(existsSync(file())).toBe(false);

    // 30 s, 1 min, 2 min, each with the jitter random() = 0.5 adds (a tenth).
    for (const expected of [33_000, 66_000, 132_000]) {
      expect(timers).toHaveLength(1);
      const timer = timers.shift()!;
      expect(timer.ms).toBe(expected);
      timer.run();
      await apps.settled();
    }
    expect(timers).toEqual([]);
    expect(broker.registrations()).toBe(4);
    expect(stored().token).toBe(NEW);
    expect(connectionMode({})).toBe("managed");
    expect(lines.filter((line) => line.startsWith("connected-apps registration failed"))).toHaveLength(3);
  });

  it("drops a refused token it could not replace, and tries again later", async () => {
    store(OLD);
    const broker = fakeBroker({
      "GET /v1/me": [json(401, { error: "unauthorized" })],
      "POST /v1/installations": [json(503, { error: "registration is temporarily closed" }), registered(NEWER)],
    });
    const apps = start(broker.fetchImpl);
    await apps.settled();
    expect(existsSync(file())).toBe(false);
    expect(applied).toEqual([{ url: BROKER, token: OLD }, null]);
    expect(timers).toHaveLength(1);
    timers.shift()!.run();
    await apps.settled();
    expect(broker.calls.map((call) => call.path)).toEqual(["/v1/me", "/v1/installations", "/v1/installations"]);
    expect(stored().token).toBe(NEWER);
  });

  // A read-only folder refuses the write; Windows has no such mode, and root ignores it.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("never uses a token it could not save: it would be another installation after a restart", async () => {
    chmodSync(dataDir, 0o500);
    try {
      const broker = fakeBroker({ "POST /v1/installations": [registered(NEW)] });
      await start(broker.fetchImpl).settled();
      expect(broker.registrations()).toBe(1);
      expect(applied).toEqual([null]);
      expect(connectionMode({})).toBe("unavailable");
      expect(timers).toHaveLength(1);
    } finally {
      chmodSync(dataDir, 0o700);
    }
    expect(existsSync(file())).toBe(false);
  });

  it("leaves a file it does not understand as it is, and registers nothing", async () => {
    writeFileSync(file(), JSON.stringify({ version: 2, installations: {} }));
    const broker = fakeBroker({});
    await start(broker.fetchImpl).settled();
    expect(broker.calls).toEqual([]);
    expect(stored()).toEqual({ version: 2, installations: {} });
    expect(applied).toEqual([null]);
    expect(timers).toHaveLength(1);
  });

  it("registers nothing while the file cannot be read, so a passing fault never mints a second installation", async () => {
    mkdirSync(file());
    const broker = fakeBroker({});
    await start(broker.fetchImpl).settled();
    expect(broker.calls).toEqual([]);
    expect(lines.join("\n")).toMatch(/could not be read/);
    expect(timers).toHaveLength(1);
  });

  it("sends a token only to the service that issued it", async () => {
    store(OLD, "https://other-broker.example.test");
    const broker = fakeBroker({ "POST /v1/installations": [registered(NEW)] });
    await start(broker.fetchImpl).settled();
    expect(broker.calls.some((call) => call.authorization?.includes(OLD))).toBe(false);
    expect(stored()).toMatchObject({ brokerUrl: BROKER, token: NEW });
  });

  it("a Composio project key the owner saved still wins over the included service", async () => {
    store(OLD);
    await start(fakeBroker({ "GET /v1/me": [json(200, {})] }).fetchImpl).settled();
    expect(connectionMode({ composio: { apiKey: "ak_owner_project" } })).toBe("self-hosted");
    expect(connectionMode({ composio: { apiKey: "" } })).toBe("managed");
  });

  it("stops retrying once the server shuts down", async () => {
    let cleared = 0;
    const apps = start(fakeBroker({ "POST /v1/installations": [new TypeError("fetch failed")] }).fetchImpl, { clearTimer: () => { cleared += 1; } });
    await apps.settled();
    apps.stop();
    expect(cleared).toBe(1);
    timers.shift()!.run();
    await apps.settled();
    expect(applied).toEqual([null]);
  });

  it("serves the full catalog through the included service, not the short list", async () => {
    store(OLD);
    await start(fakeBroker({ "GET /v1/me": [json(200, {})] }).fetchImpl).settled();
    const catalogCalls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      catalogCalls.push(`${url} ${new Headers(init?.headers).get("authorization")}`);
      return json(200, {
        items: ["outlook", "linkedin", "calendly", "gmail"].map((slug) => ({ slug, name: slug, meta: { description: slug, logo: "" } })),
        total_items: 4, current_page: 1, total_pages: 1,
      });
    });
    try {
      const { cards, source } = await listToolkits({});
      expect(source).toBe("api");
      expect(cards.map((card) => card.slug)).toEqual(expect.arrayContaining(["outlook", "linkedin", "calendly"]));
      expect(catalogCalls).toEqual([`${BROKER}/v1/catalog Bearer ${OLD}`]);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("a server kept off the managed service", () => {
  it("with the owner's own key, sends nothing at start, not even its token check, until the key is cleared", async () => {
    store(OLD);
    let ownKey = true;
    const broker = fakeBroker({ "GET /v1/me": [json(200, {})] });
    await start(broker.fetchImpl, { ownKey: () => ownKey }).settled();
    expect(broker.calls).toEqual([]);
    expect(applied).toEqual([{ url: BROKER, token: OLD }]);
    expect(existsSync(file())).toBe(true);

    timers.shift()!.run();
    expect(broker.calls).toEqual([]);

    ownKey = false;
    const apps = start(broker.fetchImpl, { ownKey: () => ownKey });
    await apps.settled();
    expect(broker.calls.map((call) => `${call.method} ${call.path}`)).toEqual(["GET /v1/me"]);
  });

  it("a server that started on its own key registers once the key is cleared, without a restart", async () => {
    let ownKey = true;
    const broker = fakeBroker({ "POST /v1/installations": [registered(NEW)] });
    const apps = start(broker.fetchImpl, { ownKey: () => ownKey });
    await apps.settled();
    expect(broker.registrations()).toBe(0);
    ownKey = false;
    timers.shift()!.run();
    await apps.settled();
    expect(broker.registrations()).toBe(1);
    expect(applied.at(-1)).toEqual({ url: BROKER, token: NEW });
  });

  it("with no key and no switch, registers as before", async () => {
    const broker = fakeBroker({ "POST /v1/installations": [registered(NEW)] });
    await start(broker.fetchImpl, { ownKey: () => false }).settled();
    expect(broker.registrations()).toBe(1);
  });

  it("OMB_COMPOSIO_BROKER=off: a server registers nothing and shows the needs-a-key state, even with a token on the volume", async () => {
    store(OLD);
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubEnv("OMB_COMPOSIO_BROKER_URL", BROKER);
    vi.stubEnv("OMB_COMPOSIO_BROKER", "off");
    const apply = vi.fn();
    startServerConnectedApps({ server: true, dataDir, apply });
    startServerConnectedApps({ server: false, dataDir, apply });
    expect(apply).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(existsSync(file())).toBe(true);

    expect(connectedAppsBrokerUrl()).toBe("");
    setManagedBrokerAccess({ url: BROKER, token: OLD });
    expect(brokerAccess()).toBeNull();
    expect(connectionMode({})).toBe("unavailable");
    expect(connectorSetup({}, true)).toBe("needs-setup");
    expect(connectionMode({ composio: { apiKey: "ak_owner_project" } })).toBe("self-hosted");
    expect(connectorSetup({ composio: { apiKey: "ak_owner_project" } }, true)).toBe("ready");
  });

  it("registers nothing on a server that was handed its access in its environment", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubEnv("OMB_COMPOSIO_BROKER_URL", BROKER);
    vi.stubEnv("OMB_COMPOSIO_BROKER_TOKEN", OLD);
    const apply = vi.fn();
    startServerConnectedApps({ server: true, dataDir, apply });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
    expect(existsSync(file())).toBe(false);
  });

  it("the switch also wins over a token named in the server's environment", async () => {
    vi.stubEnv("OMB_COMPOSIO_BROKER_URL", BROKER);
    vi.stubEnv("OMB_COMPOSIO_BROKER_TOKEN", OLD);
    vi.resetModules();
    const fresh = await import("./composio-broker-access.ts");
    expect(fresh.brokerAccess()).toEqual({ url: BROKER, token: OLD });
    vi.stubEnv("OMB_COMPOSIO_BROKER", "off");
    expect(fresh.brokerAccess()).toBeNull();
  });
});
