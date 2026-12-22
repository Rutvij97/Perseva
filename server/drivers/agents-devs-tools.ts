// The agents catalog's report_bug tool: a person's message that tags @devs is a bug report for the Perseva team, and
// the bot answering it writes the summary that goes with it. A bot also calls it by itself when the app fails it,
// or when the person says the app does not work for them.
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const DEVS_TOOL_NAMES: ReadonlySet<string> = new Set(["report_bug"]);
export const DEVS_REPORT_PATH = "/api/internal/devs/report";

export async function callDevsTool(_name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const wentWrong = text(args.went_wrong);
  if (!wentWrong) return { text: "report_bug needs went_wrong: what the person says went wrong.", isError: true };
  const body = { went_wrong: wentWrong, ...(text(args.you_saw) ? { you_saw: text(args.you_saw) } : {}), ...(text(args.steps) ? { steps: text(args.steps) } : {}) };
  const { ok, body: answer } = await context.client.apiResponse(DEVS_REPORT_PATH, { method: "POST", body: JSON.stringify(body) });
  return ok ? { text: String(answer.text ?? "Sent.") } : { text: String(answer.error ?? "The report could not be sent. Try again shortly."), isError: true };
}

export const DEVS_TOOL_DEFINITIONS = [
  {
    name: "report_bug",
    description:
      "Send a bug report to the Perseva team (Perseva's developers) with the app's diagnostics. Call it for a message that tags @devs, once. Also call it by yourself, without being asked, when Perseva itself fails you (one of its own tools or features refuses, errors, is missing or does not do what it says, so you cannot do what the person asked), or when the person tells you something in Perseva does not work for them: the app on their computer or phone, a screen, a button, your computer or browser as they see it. Not for a website, an outside service, a command of your own that failed, or something you can simply do another way. No passwords, keys, tokens or file contents.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        went_wrong: { type: "string", maxLength: 2000, description: "What went wrong: the person's words for a @devs message, else what you could not do and which tool or feature stopped you." },
        you_saw: { type: "string", maxLength: 3000, description: "What you saw here: errors, failed tools, stuck steps, or nothing unusual." },
        steps: { type: "string", maxLength: 2000, description: "Steps to reproduce." },
      },
      required: ["went_wrong"],
    },
  },
];
