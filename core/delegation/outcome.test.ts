// Copyright (c) 2026 the Perseva authors.
import { describe, expect, it } from "vitest";

import { DELEGATED_TOOL_NAMES, DELEGATED_TOOLS, EVIDENCE_MAX_CHARS, QUESTION_MAX_CHARS, reportText, runDelegatedTool, SUMMARY_MAX_CHARS } from "./outcome.ts";

describe("what handed-over work says of itself", () => {
  it("is said with two tools", () => {
    expect([...DELEGATED_TOOL_NAMES]).toEqual(["report_result", "ask_requester"]);
    expect(DELEGATED_TOOLS.map((tool) => (tool.inputSchema as { required: string[] }).required)).toEqual([["status", "summary"], ["question"]]);
  });

  it("a report carries how it ended, what the requester needs, and what shows it", () => {
    expect(runDelegatedTool("report_result", { status: "done", summary: " March figures match the ledger. ", evidence: "ledger.xlsx rows 2-41" }, true)).toEqual({
      text: "Reported. End your turn now; one short closing line is enough.",
      outcome: { report: { status: "done", summary: "March figures match the ledger.", evidence: "ledger.xlsx rows 2-41" } },
    });
    expect(runDelegatedTool("report_result", { status: "nothing_new", summary: "No new invoices since Monday." }, true).outcome).toEqual({ report: { status: "nothing_new", summary: "No new invoices since Monday." } });
    expect(runDelegatedTool("report_result", { status: "failed", summary: "The ledger file is not there." }, true).outcome).toEqual({ report: { status: "failed", summary: "The ledger file is not there." } });
  });

  it("a question carries what is asked, what happens if nobody answers, and whether only the person can answer", () => {
    expect(runDelegatedTool("ask_requester", { question: "Net or gross?", default: "net", person_only: false }, true).outcome).toEqual({ ask: { question: "Net or gross?", default: "net", personOnly: false } });
    expect(runDelegatedTool("ask_requester", { question: "Which of your bank logins?", person_only: true }, true).outcome).toEqual({ ask: { question: "Which of your bank logins?", personOnly: true } });
    expect(runDelegatedTool("ask_requester", { question: "Net or gross?" }, true).outcome).toEqual({ ask: { question: "Net or gross?", personOnly: false } });
  });

  it("refuses a call that says nothing, or says it wrongly, and records nothing for it", () => {
    for (const [name, input] of [
      ["report_result", { status: "finished", summary: "x" }], ["report_result", { status: "done" }], ["report_result", { status: "done", summary: "   " }], ["report_result", null],
      ["ask_requester", {}], ["ask_requester", { question: "" }], ["ask_requester", { question: "Why?", person_only: "yes" }], ["something_else", { question: "x" }],
    ] as const) {
      const out = runDelegatedTool(name, input, true);
      expect(out.isError, `${name} ${JSON.stringify(input)}`).toBe(true);
      expect(out.outcome).toBeUndefined();
    }
  });

  it("is refused in a turn nobody handed over, with what to do instead", () => {
    const out = runDelegatedTool("report_result", { status: "done", summary: "x" }, false);
    expect(out).toMatchObject({ isError: true, text: expect.stringContaining("answer the person in your reply") });
    expect(out.outcome).toBeUndefined();
    expect(runDelegatedTool("ask_requester", { question: "x" }, false).isError).toBe(true);
  });

  it("cuts what is too long to carry", () => {
    const report = runDelegatedTool("report_result", { status: "done", summary: "s".repeat(SUMMARY_MAX_CHARS + 50), evidence: "e".repeat(EVIDENCE_MAX_CHARS + 50) }, true).outcome as { report: { summary: string; evidence: string } };
    expect([report.report.summary.length, report.report.evidence.length]).toEqual([SUMMARY_MAX_CHARS, EVIDENCE_MAX_CHARS]);
    const ask = runDelegatedTool("ask_requester", { question: "q".repeat(QUESTION_MAX_CHARS + 5) }, true).outcome as { ask: { question: string } };
    expect(ask.ask.question.length).toBe(QUESTION_MAX_CHARS);
  });

  it("is read by the requester as the summary with its evidence", () => {
    expect(reportText({ status: "done", summary: "Figures match.", evidence: "rows 2-41" })).toBe("Figures match.\n\nEvidence: rows 2-41");
    expect(reportText({ status: "done", summary: "Figures match." })).toBe("Figures match.");
  });
});
