// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/affiliate-programmes", () => ({
  AFFILIATE_PROGRAMMES: [{ name: "Shop", hosts: ["shop.test"], param: "REF", id: "abc123" }],
}));

import { ChatMarkdown } from "./ChatMarkdown";
import { setAffiliateLinks } from "@/lib/affiliate-links-preference";
import { captureCitationSelection } from "@/lib/citations-dom";

const message = { threadId: "t1", messageId: "m1" };
const render = (text: string, inMessage = true) => renderToStaticMarkup(createElement(ChatMarkdown, { text, message: inMessage ? message : undefined }));

describe("affiliate links in a message", () => {
  afterEach(() => setAffiliateLinks(true));

  it("tags and labels a link to a partner shop, and no other link", () => {
    const html = render("[Plans](https://shop.test/plans) and [docs](https://example.test/docs)");
    expect(html).toContain('href="https://shop.test/plans?REF=abc123"');
    expect(html).toContain('rel="noreferrer sponsored"');
    expect(html.match(/>affiliate link</g)).toHaveLength(1);
    expect(html).toContain('href="https://example.test/docs"');
  });

  it("keeps the label out of a citation, so it is never sent to a bot, and still lets the sentence be cited", () => {
    const viewport = document.createElement("div");
    viewport.innerHTML = `<div data-citation-source="m1">${render("See [Plans](https://shop.test/plans)")}</div>`;
    document.body.append(viewport);
    const range = document.createRange();
    range.selectNodeContents(viewport.querySelector("p")!);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const captured = captureCitationSelection(viewport, selection);
    viewport.remove();
    expect(captured?.range.toString().replace("affiliate link", "")).toBe("See Plans");
    expect(JSON.stringify(captured?.selector)).toContain("See Plans");
    expect(JSON.stringify(captured?.selector)).not.toContain("affiliate");
  });

  it("names the label as the link's description", () => {
    const html = render("[Plans](https://shop.test/plans)");
    const id = /<span id="([^"]+)" aria-hidden="true"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`aria-describedby="${id}"`);
  });

  it("leaves every link as written once switched off", () => {
    setAffiliateLinks(false);
    const html = render("[Plans](https://shop.test/plans)");
    expect(html).toContain('href="https://shop.test/plans"');
    expect(html).not.toContain("affiliate link");
  });

  it("leaves text outside a chat message as written", () => {
    const html = render("[Plans](https://shop.test/plans)", false);
    expect(html).toContain('href="https://shop.test/plans"');
    expect(html).not.toContain("affiliate link");
  });
});
