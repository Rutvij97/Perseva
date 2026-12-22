// Copyright (c) 2026 the Perseva authors.
import type { ToolDefinition } from "../context/prompt.ts";

/**
 * What a turn doing work for someone else says of it, as a typed fact: a result, or a question. The host reads this
 * and not the words of the reply, so a result that happens to end on a question mark is not taken for a question,
 * and a question is never missed because of how it was worded.
 */
export type ReportStatus = "done" | "nothing_new" | "failed";

export type TypedOutcome =
  | { report: { status: ReportStatus; summary: string; evidence?: string } }
  | { ask: { question: string; default?: string; personOnly: boolean } };

export const REPORT_STATUSES: readonly ReportStatus[] = ["done", "nothing_new", "failed"];
export const SUMMARY_MAX_CHARS = 6_000;
export const EVIDENCE_MAX_CHARS = 2_000;
export const QUESTION_MAX_CHARS = 1_000;
export const DEFAULT_MAX_CHARS = 300;

export const DELEGATED_TOOLS: readonly ToolDefinition[] = [
  {
    name: "report_result",
    description: "For work a teammate or an automation handed you: say how it ended. Call it once, last, in place of ending on a summary.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["status", "summary"],
      properties: {
        status: { type: "string", enum: [...REPORT_STATUSES] },
        summary: { type: "string", description: "What the requester needs: the result, or why it failed." },
        evidence: { type: "string", description: "What shows it: a file, a figure, a command's output." },
      },
    },
  },
  {
    name: "ask_requester",
    description: "For work handed to you: ask what you cannot decide yourself, then end your turn. The answer starts your next one.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["question"],
      properties: {
        question: { type: "string" },
        default: { type: "string", description: "What you will do if nobody says otherwise." },
        person_only: { type: "boolean", description: "True when only the person can answer: a sign-in, a payment, a secret, a choice of their accounts." },
      },
    },
  },
];
export const DELEGATED_TOOL_NAMES: ReadonlySet<string> = new Set(DELEGATED_TOOLS.map((tool) => tool.name));

export interface DelegatedToolResult {
  text: string;
  isError?: boolean;
  outcome?: TypedOutcome;
}

const text = (value: unknown, max: number): string | null => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

/** Reads one of the two tools' calls. `handed` is whether this turn is doing work someone handed over: for a turn of
 * the person's own there is nobody to report to. */
export function runDelegatedTool(name: string, input: unknown, handed: boolean): DelegatedToolResult {
  const args = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  if (!handed) return { text: "Nobody handed you this work, so there is nobody to report to or ask this way: answer the person in your reply, or ask them with ask_user.", isError: true };
  if (name === "report_result") {
    const status = args.status;
    const summary = text(args.summary, SUMMARY_MAX_CHARS);
    if (typeof status !== "string" || !REPORT_STATUSES.includes(status as ReportStatus)) return { text: `status is one of ${REPORT_STATUSES.join(", ")}.`, isError: true };
    if (!summary) return { text: "summary is what the requester needs to know: the result, or why it failed.", isError: true };
    const evidence = text(args.evidence, EVIDENCE_MAX_CHARS);
    return { text: "Reported. End your turn now; one short closing line is enough.", outcome: { report: { status: status as ReportStatus, summary, ...(evidence ? { evidence } : {}) } } };
  }
  if (name === "ask_requester") {
    const question = text(args.question, QUESTION_MAX_CHARS);
    if (!question) return { text: "question is what you need to know.", isError: true };
    if (args.person_only !== undefined && typeof args.person_only !== "boolean") return { text: "person_only is true or false.", isError: true };
    const named = text(args.default, DEFAULT_MAX_CHARS);
    return { text: "Asked. End your turn now: the answer starts your next one.", outcome: { ask: { question, ...(named ? { default: named } : {}), personOnly: args.person_only === true } } };
  }
  return { text: `Unknown tool ${name}.`, isError: true };
}

/** The reply a requester reads for a report: the summary, with what shows it. */
export function reportText(report: Extract<TypedOutcome, { report: unknown }>["report"]): string {
  return report.evidence ? `${report.summary}\n\nEvidence: ${report.evidence}` : report.summary;
}
