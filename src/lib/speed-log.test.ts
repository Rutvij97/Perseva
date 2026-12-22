import { describe, expect, it } from "vitest";

import { plainPath } from "./speed-log";

describe("a slow request in the speed log", () => {
  it("is named by its path with every id taken out, and never by its query", () => {
    expect(plainPath("https://my.server/api/threads/0f0f0f0f-1111-4222-8333-444444444444/messages/5c556ff3-aaaa-4bbb-8ccc-dddddddddddd/file?path=/home/ana/contract.pdf"))
      .toBe("/api/threads/:id/messages/:id/file");
    expect(plainPath("/api/bots?messages=200")).toBe("/api/bots");
    expect(plainPath("/api/work-projects/a9b9f599-44b6-4fc8-97d8-29734dfc2dcd/files/launch-plan.md")).toBe("/api/work-projects/:id/files/:name");
  });

  it("keeps no name a person chose: a connector, a skill or a department named after a client is only \":name\"", () => {
    expect(plainPath("/api/mcp/servers/acme-corp/test")).toBe("/api/mcp/servers/:name/test");
    expect(plainPath("/api/skills/acme-renewal")).toBe("/api/skills/:name");
    expect(plainPath("/api/bots/42/messages")).toBe("/api/bots/:id/messages");
    expect(plainPath("/api/something-new/Ana")).toBe("/api/:name/:name");
    expect(plainPath("/api/mcp/servers/:name/test"), "reduced twice is the same").toBe("/api/mcp/servers/:name/test");
  });
});
