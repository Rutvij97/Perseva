// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { createErrorReporter, pageFailure, reportCaughtFailure, reportPageFailures, REPORTS_PER_PAGE } from "./error-reporting";

const thrown = (message: string, name = "TypeError") => {
  const error = new Error(message);
  error.name = name;
  error.stack = `${name}: ${message}\n    at render (https://bots.example.com/assets/index-abc123.js:1:2345)\n    at commit (https://bots.example.com/assets/index-abc123.js:1:9876)`;
  return error;
};

describe("what a page reports about a failure", () => {
  it("is its name, its message and where in the code, and nothing else", () => {
    expect(pageFailure(thrown("x is not a function"))).toEqual({
      name: "TypeError", message: "x is not a function",
      stack: ["at render (https://bots.example.com/assets/index-abc123.js:1:2345)", "at commit (https://bots.example.com/assets/index-abc123.js:1:9876)"],
    });
    expect(pageFailure("plain words")).toEqual({ name: "Error", message: "plain words", stack: [] });
    expect(pageFailure(thrown("y".repeat(5_000)))!.message).toHaveLength(2_000);
  });

  it("is nothing for what says nothing about this app", () => {
    for (const message of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", "ResizeObserver loop completed with undelivered notifications.", "Script error.", "The user aborted a request.", "signal is aborted without reason"]) {
      expect(pageFailure(thrown(message)), message).toBeNull();
    }
    expect(pageFailure(thrown("stopped", "AbortError"))).toBeNull();
    expect(pageFailure(new Error(""))).toBeNull();
    expect(pageFailure(undefined)).toBeNull();
    expect(pageFailure({ not: "an error" })).toBeNull();
  });
});

describe("a page's reporter", () => {
  it("tells the server each distinct failure once", () => {
    const sent: unknown[] = [];
    const reporter = createErrorReporter((body) => sent.push(JSON.parse(body)));
    reporter.report(thrown("x is not a function"));
    reporter.report(thrown("x is not a function"));
    reporter.report(thrown("y is undefined"));
    reporter.report(thrown("Failed to fetch"));
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ place: "browser", name: "TypeError", message: "x is not a function" });
  });

  it("stops after a page's worth, however many more there are", () => {
    const sent: string[] = [];
    const reporter = createErrorReporter((body) => sent.push(body));
    for (let index = 0; index < REPORTS_PER_PAGE + 15; index++) reporter.report(thrown(`failure number ${index}`));
    expect(sent).toHaveLength(REPORTS_PER_PAGE);
  });

  it("hears uncaught errors, unhandled rejections and what a boundary caught", () => {
    const sent: Array<{ message: string }> = [];
    const listeners = new Map<string, (event: unknown) => void>();
    reportPageFailures({ addEventListener: ((type: string, listener: (event: unknown) => void) => { listeners.set(type, listener); }) as Window["addEventListener"] }, (body) => sent.push(JSON.parse(body)));
    listeners.get("error")!({ error: thrown("thrown in a handler"), message: "thrown in a handler" });
    listeners.get("error")!({ error: null, message: "only words" });
    listeners.get("unhandledrejection")!({ reason: thrown("a promise nobody caught") });
    reportCaughtFailure(thrown("a render that threw"));
    expect(sent.map((one) => one.message)).toEqual(["thrown in a handler", "only words", "a promise nobody caught", "a render that threw"]);
  });
});
