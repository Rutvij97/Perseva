// Copyright (c) 2026 the Perseva authors.
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";

import { PORTAL_FORMAT_SCRIPT } from "./portal-format.ts";

const open: Window[] = [];
afterEach(async () => { for (const window of open.splice(0)) { await window.happyDOM.abort(); window.close(); } });

/** The page's own formatter, run in a browser's document, and what it drew. */
function drawn(text: string) {
  const window = new Window({ url: "https://desk.example.test/hooks/portal", settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true } });
  open.push(window);
  window.document.write(`<!doctype html><html><body><div id="out"></div><script>${PORTAL_FORMAT_SCRIPT}\nwindow.draw = function (text) { format(document.getElementById("out"), text); };</script></body></html>`);
  (window as unknown as { draw(text: string): void }).draw(text);
  const out = window.document.getElementById("out")!;
  return { window, out, html: out.innerHTML, all: (selector: string) => [...out.querySelectorAll(selector)] };
}

describe("an answer's formatting on the client's page", () => {
  it("draws paragraphs, a heading, bold, italic and code", () => {
    const { html } = drawn("## March report\nRevenue is **up 4%** and costs are *flat*.\nSee `ledger.xlsx`.\n\nA second paragraph.");
    expect(html).toBe('<div class="h">March report</div><p>Revenue is <strong>up 4%</strong> and costs are <em>flat</em>.<br>See <code>ledger.xlsx</code>.</p><p>A second paragraph.</p>');
  });

  it("draws lists, numbered from where they start, and keeps two kinds apart", () => {
    const { html } = drawn("Steps:\n- one\n- **two**\n* three\n3. first\n4) second\nDone.");
    expect(html).toBe('<p>Steps:</p><ul><li>one</li><li><strong>two</strong></li><li>three</li></ul><ol start="3"><li>first</li><li>second</li></ol><p>Done.</p>');
  });

  it("draws a fenced block and a table exactly as written, with nothing in them read as formatting", () => {
    const { all } = drawn("Run:\n```sh\nnpm test -- **all**\n<b>x</b>\n```\n| a | b |\n|---|---|\n| *1* | 2 |\nend");
    expect(all("pre").map((pre) => pre.textContent)).toEqual(["npm test -- **all**\n<b>x</b>", "| a | b |\n|---|---|\n| *1* | 2 |"]);
    expect(all("pre strong, pre em, pre b")).toEqual([]);
  });

  it("makes a link only of an http or https address, opened in a new tab that is told nothing of this one", () => {
    const { all, out } = drawn("Read [the guide](https://example.com/guide?x=1) or https://example.org/a_b. Not [this](javascript:alert(1)) nor [that](data:text/html,hi) nor ftp://example.net/file.");
    const links = all("a");
    expect(links.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("rel"), a.getAttribute("target")])).toEqual([
      ["the guide", "https://example.com/guide?x=1", "noopener noreferrer", "_blank"],
      ["https://example.org/a_b", "https://example.org/a_b", "noopener noreferrer", "_blank"],
    ]);
    expect(out.textContent).toContain("[this](javascript:alert(1))");
    expect(out.textContent).toContain("[that](data:text/html,hi)");
    expect(out.textContent).toContain("ftp://example.net/file");
  });

  it("never reads what an answer says as markup, whatever it is wrapped in", () => {
    const text = 'Hi <img src=x onerror="window.pwned=1"> **<script>window.pwned=2</script>** [<b>x</b>](https://example.com/"onmouseover="window.pwned=3) `<i>y</i>`\n# <u>z</u>\n- <s>w</s>';
    const { window, out, all } = drawn(text);
    expect(all("img, script, b, i, u, s")).toEqual([]);
    expect((window as unknown as { pwned?: number }).pwned).toBeUndefined();
    expect(out.textContent).toContain('<img src=x onerror="window.pwned=1">');
    expect(out.textContent).toContain("<script>window.pwned=2</script>");
    for (const link of all("a")) {
      expect(link.getAttributeNames().sort()).toEqual(["href", "rel", "target"]);
      expect(link.getAttribute("href")).toMatch(/^https:\/\/example\.com\//);
    }
  });

  it("shows what it does not understand as it was written, and loses nothing", () => {
    for (const text of ["2 * 3 * 4 = 24", "snake_case_name and __init__", "a ** b", "**unclosed", "`unclosed", "[no link](", "", "   ", "one\n\n\n\ntwo", "# ", "-", "1."]) {
      const { out } = drawn(text);
      expect(out.textContent!.replace(/\s+/g, ""), JSON.stringify(text)).toBe(text.replace(/^#+\s+/gm, "").replace(/\s+/g, ""));
    }
  });
});
