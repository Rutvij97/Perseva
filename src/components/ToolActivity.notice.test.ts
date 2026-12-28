import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const mode = vi.hoisted(() => ({ advanced: false }));
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => mode.advanced }));

const { ToolActivity } = await import("./ToolActivity");

const render = (tool: Parameters<typeof ToolActivity>[0]["tool"]) => renderToStaticMarkup(createElement(ToolActivity, { tool }));

const resumed = { name: "Resuming after a restart", ok: true, nameCode: "chat.notice.resumingAfterRestart" };
const { heldMemberLine } = await import("../../server/room-holds");
const held = (name: string) => ({ name: heldMemberLine(name), ok: false });

afterEach(() => {
  mode.advanced = false;
});

describe("a server notice in ToolActivity", () => {
  it.each([false, true])("is shown as words, never as a tool name (advanced: %s)", (advanced) => {
    mode.advanced = advanced;
    const html = render(resumed);
    expect(html).toContain("Resuming after a restart");
    expect(html).not.toContain('data-testid="tool-name"');
  });

  it("keeps the server's words for a code this build does not know, and fills a name", () => {
    expect(render({ name: "A notice from a newer server", ok: true, nameCode: "chat.notice.inventedLater" })).toContain("A notice from a newer server");
    const line = render(held("Scout"));
    expect(line).toContain("Scout is held (stopped by you) — @mention it or say resume");
    expect(line).not.toContain("{name}");
  });

  it("shows markup in a name as text", () => {
    const html = render(held("<img src=x onerror=alert(1)>"));
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; is held");
    expect(html).not.toContain("<img");
  });
});
