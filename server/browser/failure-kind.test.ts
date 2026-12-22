// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { DriverError } from "./cdp/errors.ts";
import { toolFailure } from "./dispatch.ts";
import { FAILURE_ADVICE, failureNote, kindOfError, kindOfNetError, kindOfStatus, type FailureKind } from "./failure-kind.ts";

const text = (result: ReturnType<typeof toolFailure>) => (result?.content ?? []).map((part) => (part.type === "text" ? part.text : "")).join("\n");

describe("what kind of failure a browser call met", () => {
  it("reads a site's answer: sign in, refused, not there, slow down, or try again", () => {
    const expected: Array<[number, FailureKind | null]> = [
      [401, "auth"], [407, "auth"], [403, "blocked"], [451, "blocked"], [404, "not_found"], [410, "not_found"], [429, "quota"],
      [408, "transient"], [425, "transient"], [500, "transient"], [502, "transient"], [503, "transient"], [599, "transient"],
      // An answer that is not a failure, and failures that are the request's own fault, have no kind.
      [200, null], [204, null], [301, null], [399, null], [400, null], [405, null], [422, null],
    ];
    for (const [status, kind] of expected) expect(kindOfStatus(status), String(status)).toBe(kind);
    for (const none of [null, undefined, Number.NaN]) expect(kindOfStatus(none)).toBeNull();
  });

  it("reads Chrome's own name for a navigation that failed", () => {
    const expected: Array<[string, FailureKind | null]> = [
      ["ERR_NAME_NOT_RESOLVED", "not_found"],
      ["ERR_CONNECTION_RESET", "transient"], ["ERR_CONNECTION_REFUSED", "transient"], ["ERR_CONNECTION_CLOSED", "transient"], ["ERR_TIMED_OUT", "transient"],
      ["ERR_INTERNET_DISCONNECTED", "transient"], ["ERR_ADDRESS_UNREACHABLE", "transient"], ["ERR_EMPTY_RESPONSE", "transient"], ["ERR_NETWORK_CHANGED", "transient"], ["ERR_HTTP2_PROTOCOL_ERROR", "transient"],
      ["ERR_BLOCKED_BY_CLIENT", "blocked"], ["ERR_BLOCKED_BY_ADMINISTRATOR", "blocked"], ["ERR_CERT_AUTHORITY_INVALID", "blocked"], ["ERR_SSL_PROTOCOL_ERROR", "blocked"], ["ERR_TOO_MANY_REDIRECTS", "blocked"],
      ["ERR_ABORTED", null], ["ERR_FAILED", null], ["something else", null], ["", null],
    ];
    for (const [name, kind] of expected) expect(kindOfNetError(name), name).toBe(kind);
  });

  it("gives a kind to what the world did, and none to what the call itself got wrong", () => {
    expect(kindOfError(new DriverError("navigation", "Navigation to https://x.example failed: ERR_CONNECTION_RESET", { netError: "ERR_CONNECTION_RESET" }))).toBe("transient");
    expect(kindOfError(new DriverError("navigation", "Navigation failed: ERR_NAME_NOT_RESOLVED", { netError: "ERR_NAME_NOT_RESOLVED" }))).toBe("not_found");
    expect(kindOfError(new DriverError("timeout", "The page did not start loading within 15000 ms."))).toBe("transient");
    expect(kindOfError(new DriverError("timeout", "The page did not reach load within 15000 ms; it may still be loading."))).toBe("transient");
    // A wait whose condition never held, a stale ref, a covered button: each already says what to change.
    expect(kindOfError(new DriverError("timeout", "Waited 15000ms without every condition holding."))).toBeNull();
    expect(kindOfError(new DriverError("stale-ref", "The element ref e9 is stale"))).toBeNull();
    expect(kindOfError(new DriverError("navigation", "it was downloaded instead", { download: true }))).toBeNull();
    expect(kindOfError(new Error("ERR_CONNECTION_RESET"))).toBeNull();
    expect(kindOfError("ERR_CONNECTION_RESET")).toBeNull();
  });

  it("ends the failure the model reads with its kind and what to do next", () => {
    const failed = toolFailure(new DriverError("navigation", "Navigation to https://x.example failed: ERR_CONNECTION_RESET", { netError: "ERR_CONNECTION_RESET" }));
    expect(failed?.isError).toBe(true);
    expect(text(failed)).toBe(`Navigation to https://x.example failed: ERR_CONNECTION_RESET\n${failureNote("transient")}`);
    expect(text(toolFailure(new DriverError("stale-ref", "The element ref e9 is stale")))).toBe("The element ref e9 is stale");
    for (const kind of Object.keys(FAILURE_ADVICE) as FailureKind[]) expect(failureNote(kind)).toBe(`Failure kind: ${kind}. ${FAILURE_ADVICE[kind]}`);
    // Only a sign-in is something to ask the person for; the rest are the bot's to route around.
    expect(Object.entries(FAILURE_ADVICE).filter(([, advice]) => advice.includes("request_sign_in")).map(([kind]) => kind)).toEqual(["auth"]);
    expect(FAILURE_ADVICE.transient).toContain("once");
    for (const kind of ["not_found", "blocked", "quota"] as const) expect(FAILURE_ADVICE[kind]).toMatch(/do not (retry|repeat)/);
  });
});
