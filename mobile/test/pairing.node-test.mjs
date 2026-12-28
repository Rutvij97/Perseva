// Copyright (c) 2026 the Perseva authors.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readPairingLink, readTyped, serverLabel, serverOrigin } from "../www/pairing.js";

const TOKEN = `psv_pair_${"A".repeat(43)}`;
const link = (fields) => `perseva://pair?${Object.entries(fields).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`;
const endpoints = (list) => Buffer.from(JSON.stringify(list)).toString("base64url");

describe("a server's address", () => {
  it("is kept as an origin, with https assumed for a public name", () => {
    assert.equal(serverOrigin("https://bots.example.com"), "https://bots.example.com");
    assert.equal(serverOrigin("bots.example.com"), "https://bots.example.com");
    assert.equal(serverOrigin(" https://bots.example.com/ "), "https://bots.example.com");
    assert.equal(serverOrigin("https://bots.example.com:8443"), "https://bots.example.com:8443");
  });

  it("takes plain http only on this device, a private network or a tailnet", () => {
    assert.equal(serverOrigin("http://10.0.2.2:8799"), "http://10.0.2.2:8799");
    assert.equal(serverOrigin("192.168.1.20:8799"), "http://192.168.1.20:8799");
    assert.equal(serverOrigin("http://mac.tail1234.ts.net:8799"), "http://mac.tail1234.ts.net:8799");
    assert.equal(serverOrigin("http://localhost:8799"), "http://localhost:8799");
    assert.equal(serverOrigin("http://bots.example.com"), null);
    assert.equal(serverOrigin("http://8.8.8.8:8799"), null);
    assert.equal(serverOrigin("http://172.32.0.1"), null);
  });

  it("refuses a sign-in, a path, a query, another scheme and nonsense", () => {
    for (const bad of ["https://user:pw@bots.example.com", "https://bots.example.com/app", "https://bots.example.com/?x=1", "https://bots.example.com/#x", "ftp://bots.example.com", "javascript:alert(1)", "https://bots..example.com", "", "   ", "https://"]) {
      assert.equal(serverOrigin(bad), null, bad);
    }
  });
});

describe("a scanned pairing link", () => {
  it("gives the server's address, its one-time token and its name", () => {
    assert.deepEqual(readPairingLink(link({ address: "https://bots.example.com", token: TOKEN, name: "Ada's server" })),
      { ok: true, origin: "https://bots.example.com", code: TOKEN, name: "Ada's server" });
  });

  it("falls back to the six digits when the token is not one", () => {
    assert.deepEqual(readPairingLink(link({ address: "https://bots.example.com", token: "nope", code: "482913" })),
      { ok: true, origin: "https://bots.example.com", code: "482913", name: "" });
    assert.deepEqual(readPairingLink(link({ address: "https://bots.example.com", token: "nope" })), { ok: false, problem: "no-code" });
  });

  it("prefers an https address among the ways in it lists", () => {
    const routes = endpoints([{ url: "http://192.168.1.20:8799", kind: "lan", priority: 1 }, { url: "https://bots.example.com", kind: "hosted", priority: 5 }]);
    assert.equal(readPairingLink(link({ address: "http://192.168.1.20:8799", token: TOKEN, endpoints: routes })).origin, "https://bots.example.com");
  });

  it("says so when the link is a computer's phone link, which names a host and port", () => {
    assert.deepEqual(readPairingLink(link({ address: "192.168.1.20:8810", token: TOKEN })), { ok: false, problem: "computer-link" });
    assert.deepEqual(readPairingLink(link({ token: TOKEN })), { ok: false, problem: "no-address" });
  });

  it("never takes a public address over plain http from a link", () => {
    assert.deepEqual(readPairingLink(link({ address: "http://bots.example.com", token: TOKEN })), { ok: false, problem: "computer-link" });
  });

  it("reads the browser's own pairing address too", () => {
    assert.deepEqual(readPairingLink("https://bots.example.com/pair#code=ABCD-EFGH-JKLM"), { ok: true, origin: "https://bots.example.com", code: "ABCD-EFGH-JKLM", name: "" });
    // What the desktop app shows once Same Wi-Fi or Tailscale is on: this computer's own server, on the network.
    assert.deepEqual(readPairingLink("http://192.168.1.20:8799/pair#code=7KQ2-M9XD-H4TP"), { ok: true, origin: "http://192.168.1.20:8799", code: "7KQ2-M9XD-H4TP", name: "" });
    assert.deepEqual(readPairingLink("https://mac.tail1234.ts.net/pair#code=7KQ2-M9XD-H4TP"), { ok: true, origin: "https://mac.tail1234.ts.net", code: "7KQ2-M9XD-H4TP", name: "" });
    assert.deepEqual(readPairingLink("https://bots.example.com/pair"), { ok: false, problem: "no-code" });
    assert.deepEqual(readPairingLink("https://bots.example.com/pair#code=%ZZ"), { ok: false, problem: "no-code" }, "a code that cannot be decoded is no code, not a crash");
  });

  it("refuses anything else", () => {
    assert.deepEqual(readPairingLink(""), { ok: false, problem: "empty" });
    assert.deepEqual(readPairingLink("hello"), { ok: false, problem: "not-a-link" });
    assert.deepEqual(readPairingLink("otherapp://pair?token=x"), { ok: false, problem: "not-a-link" });
  });
});

describe("an address and code typed by hand", () => {
  it("are taken together", () => {
    assert.deepEqual(readTyped("bots.example.com", "ABCD-EFGH-JKLM"), { ok: true, origin: "https://bots.example.com", code: "ABCD-EFGH-JKLM", name: "" });
    assert.deepEqual(readTyped("10.0.2.2:8799", "482913"), { ok: true, origin: "http://10.0.2.2:8799", code: "482913", name: "" });
    assert.equal(readTyped("https://bots.example.com", TOKEN).ok, true);
  });

  it("say which part is missing", () => {
    assert.deepEqual(readTyped("", "482913"), { ok: false, problem: "no-address" });
    assert.deepEqual(readTyped("bots.example.com", ""), { ok: false, problem: "no-code" });
    assert.deepEqual(readTyped("bots.example.com", "a b"), { ok: false, problem: "no-code" });
  });
});

describe("what a server is called", () => {
  it("is its own name, else its host", () => {
    assert.equal(serverLabel("https://bots.example.com", "Ada's server"), "Ada's server");
    assert.equal(serverLabel("https://bots.example.com:8443", ""), "bots.example.com");
  });
});
