import { describe, expect, it } from "vitest";

import { availableTools, catalogProfileFromEnv, fullInputSchema } from "./agents-catalog.ts";
import { PERSEVA_TOOL_DEFINITIONS } from "./agents-perseva-tools.ts";

const listed = (env: Record<string, string>) => availableTools(catalogProfileFromEnv({ OMB_BOT_ID: "perseva", OMB_CHIEF_OF_STAFF: "1", ...env }));

describe("Perseva's two notification tools on the wire", () => {
  const NAMES = ["list_unread_notifications", "mark_notifications_read"];
  const perseva = listed({ OMB_PERSEVA: "1" }).filter((tool) => NAMES.includes(tool.name)) as Array<{ name: string; inputSchema: Record<string, any> }>;

  it("are listed in this order, only with OMB_PERSEVA", () => {
    expect(perseva.map((tool) => tool.name)).toEqual(["list_unread_notifications", "mark_notifications_read"]);
    for (const env of [{}, { OMB_PERSEVA: "0" }, { OMB_PERSEVA: "true" }] as Array<Record<string, string>>) {
      expect(listed(env).map((tool) => tool.name)).not.toEqual(expect.arrayContaining(["mark_notifications_read"]));
    }
  });

  it("keep flat, closed schemas with the required fields", () => {
    expect(perseva.map((tool) => [tool.inputSchema.type, tool.inputSchema.additionalProperties, Object.keys(tool.inputSchema.properties), tool.inputSchema.required ?? []])).toEqual([
      ["object", false, [], []],
      ["object", false, ["ids"], ["ids"]],
    ]);
    expect(perseva[1]!.inputSchema.properties.ids).toEqual({ type: "array", items: { type: "string" } });
    expect(fullInputSchema("mark_notifications_read")).toMatchObject({ properties: { ids: { type: "array", maxItems: 40 } } });
    expect(JSON.stringify(PERSEVA_TOOL_DEFINITIONS)).not.toMatch(/"(oneOf|anyOf|allOf|const|format)"/);
  });
});
