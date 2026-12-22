// Copyright (c) 2026 the Perseva authors.

/** What an answer's formatting looks like on the client's page. */
export const PORTAL_FORMAT_STYLE = `
.line .text.rich { white-space: normal; }
.rich p { margin: 0 0 8px; }
.rich ul, .rich ol { margin: 0 0 8px; padding-left: 22px; }
.rich li { margin: 2px 0; }
.rich .h { font-weight: 600; margin: 4px 0 6px; }
.rich code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--line); border-radius: 4px; padding: 1px 4px; }
.rich pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; background: var(--line); border-radius: 8px; padding: 8px 10px; margin: 0 0 8px; overflow-x: auto; white-space: pre; }
.rich a { color: inherit; text-decoration: underline; overflow-wrap: anywhere; }
.rich > :last-child { margin-bottom: 0; }
`;

/** Draws an answer's Markdown into a node: paragraphs, headings, lists, code, bold, italic and links to the web. Every
 * piece is made as an element with its text set, never read as markup, so nothing an answer says can become a tag, a
 * script or a link to anything but an http or https address. A link opens in a new tab and tells the page it opens
 * nothing of where it came from. What is not understood is shown as it was written. */
export const PORTAL_FORMAT_SCRIPT = String.raw`
  function piece(tag, text) { var node = document.createElement(tag); if (text !== undefined) node.textContent = text; return node; }
  function inline(parent, text) {
    var re = /(\x60[^\x60\n]+\x60)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|(\[[^\]\n]+\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?"'])/g;
    var last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var token = m[0], node;
      if (m[1]) node = piece("code", token.slice(1, -1));
      else if (m[2]) { node = piece("strong"); inline(node, token.slice(2, -2)); }
      else if (m[3]) { node = piece("em"); inline(node, token.slice(1, -1)); }
      else {
        node = piece("a", m[4] ? token.slice(1, token.indexOf("](")) : token);
        node.setAttribute("href", m[5] || token);
        node.setAttribute("rel", "noopener noreferrer");
        node.setAttribute("target", "_blank");
      }
      parent.appendChild(node);
      last = m.index + token.length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }
  function format(parent, text) {
    var FENCE = /^\s*\x60\x60\x60/, ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/, ROW = /^\s*\|.*\|\s*$/;
    var lines = String(text).split("\n"), i = 0, para = [];
    function flush() {
      if (!para.length) return;
      var p = piece("p");
      para.forEach(function (line, n) { if (n) p.appendChild(piece("br")); inline(p, line); });
      parent.appendChild(p);
      para = [];
    }
    while (i < lines.length) {
      var line = lines[i];
      if (FENCE.test(line)) {
        flush();
        var code = [];
        for (i += 1; i < lines.length && !FENCE.test(lines[i]); i += 1) code.push(lines[i]);
        i += 1;
        parent.appendChild(piece("pre", code.join("\n")));
        continue;
      }
      var head = /^#{1,6}\s+(.*)$/.exec(line);
      if (head) { flush(); var h = piece("div"); h.className = "h"; inline(h, head[1]); parent.appendChild(h); i += 1; continue; }
      var item = ITEM.exec(line);
      if (item) {
        flush();
        var ordered = item[1] !== undefined, list = piece(ordered ? "ol" : "ul");
        if (ordered && item[1] !== "1") list.setAttribute("start", item[1]);
        for (; i < lines.length; i += 1) {
          var next = ITEM.exec(lines[i]);
          if (!next || (next[1] !== undefined) !== ordered) break;
          var li = piece("li");
          inline(li, next[2]);
          list.appendChild(li);
        }
        parent.appendChild(list);
        continue;
      }
      if (ROW.test(line)) {
        flush();
        var rows = [];
        for (; i < lines.length && ROW.test(lines[i]); i += 1) rows.push(lines[i].trim());
        parent.appendChild(piece("pre", rows.join("\n")));
        continue;
      }
      if (!line.trim()) flush(); else para.push(line);
      i += 1;
    }
    flush();
  }
`;
