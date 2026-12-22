// Copyright (c) 2026 the Perseva authors.
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import { PORTAL_FORMAT_SCRIPT, PORTAL_FORMAT_STYLE } from "./portal-format.ts";

/** Every line the client's page shows, by its key in the language packs. */
export const PORTAL_WORDS = [
  "server.portal.title", "server.portal.opening", "server.portal.linkInvalid", "server.portal.signedOut", "server.portal.signOut", "server.portal.signedInAs",
  "server.portal.nothingShared", "server.portal.withAssistant", "server.portal.back", "server.portal.empty", "server.portal.you", "server.portal.team",
  "server.portal.working", "server.portal.noAnswer", "server.portal.write", "server.portal.send", "server.portal.note", "server.portal.noteSend",
  "server.portal.notesTitle", "server.portal.notesHint", "server.portal.viewOnly", "server.portal.commentOnly", "server.portal.busy", "server.portal.paused",
  "server.portal.unavailable", "server.portal.tryAgain", "server.portal.tooLong", "server.portal.tooMany", "server.portal.offline", "server.portal.goalProgress",
  "server.portal.gone", "server.portal.needsScript", "server.portal.earlier",
] as const satisfies readonly ServerLineKey[];

/** The language a browser asks for first, as a tag the packs understand. */
export function portalLanguage(acceptLanguage: string | undefined): string {
  const first = (acceptLanguage ?? "").split(",")[0]?.split(";")[0]?.trim().toLowerCase() ?? "";
  return /^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/.test(first) ? first : "en";
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** JSON that is safe inside a script element: nothing in it can close the element or open a comment. */
const inert = (value: unknown) => JSON.stringify(value).replace(new RegExp("[<>&\\u2028\\u2029]", "g"), (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** What the page may do, said to the browser: its own script and style and nothing else, talk only to where it came from,
 * be framed by nobody, send no referrer. */
export function portalPageHeaders(nonce: string): Record<string, string> {
  return {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "x-robots-tag": "noindex, nofollow",
  };
}

const STYLE = `
:root { color-scheme: light dark; --bg: #f6f5f2; --card: #ffffff; --ink: #1c1b19; --soft: #6b675f; --line: #e2dfd8; --mine: #1f4f46; --mine-ink: #ffffff; --accent: #1f4f46; --warn: #8a4b12; }
@media (prefers-color-scheme: dark) { :root { --bg: #171614; --card: #211f1c; --ink: #eceae5; --soft: #a39e94; --line: #34312c; --mine: #2f7466; --mine-ink: #ffffff; --accent: #6fbfae; --warn: #e0a868; } }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { background: var(--bg); color: var(--ink); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
#app { max-width: 760px; margin: 0 auto; min-height: 100%; display: flex; flex-direction: column; padding: 0 16px; }
header { display: flex; align-items: center; gap: 12px; padding: 14px 0; border-bottom: 1px solid var(--line); }
header h1 { font-size: 17px; margin: 0; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
header .who { color: var(--soft); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 45%; }
@media (max-width: 520px) { header .who { display: none; } }
button { font: inherit; border: 1px solid var(--line); background: var(--card); color: var(--ink); border-radius: 8px; padding: 8px 14px; cursor: pointer; }
button:hover { border-color: var(--soft); }
button:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
button.main { background: var(--mine); border-color: var(--mine); color: var(--mine-ink); }
button:disabled { opacity: 0.55; cursor: default; }
button.link { border: 0; background: none; color: var(--accent); padding: 8px 0; }
.center { margin: auto; text-align: center; color: var(--soft); padding: 48px 8px; max-width: 420px; }
.list { list-style: none; margin: 16px 0; padding: 0; display: grid; gap: 10px; }
.list button { width: 100%; text-align: left; padding: 14px 16px; display: block; }
.list .sub, .sub { color: var(--soft); font-size: 13px; }
.lines { flex: 1; padding: 16px 0; display: flex; flex-direction: column; gap: 12px; }
.line { max-width: 88%; }
.line .from { font-size: 12px; color: var(--soft); margin: 0 4px 2px; }
.line .text { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 10px 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
.line.you { align-self: flex-end; }
.line.you .from { text-align: right; }
.line.you .text { background: var(--mine); border-color: var(--mine); color: var(--mine-ink); }
.quiet { color: var(--soft); font-size: 14px; padding: 0 4px; }
.notice { color: var(--warn); font-size: 14px; padding: 0 4px; }
.goal { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 12px 14px; max-width: 88%; }
.goal h2 { font-size: 15px; margin: 0 0 2px; }
.goal ul { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 4px; font-size: 14px; }
.goal li { display: flex; gap: 8px; }
.goal li.done { color: var(--soft); }
.goal li.cancelled { color: var(--soft); text-decoration: line-through; }
.goal li .mark { width: 1.1em; flex: none; }
.box { border-top: 1px solid var(--line); padding: 12px 0 16px; display: grid; gap: 8px; }
.row { display: flex; gap: 8px; align-items: flex-end; }
textarea { flex: 1; font: inherit; color: var(--ink); background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; resize: vertical; min-height: 46px; max-height: 40vh; }
.notes { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: 14px; }
.notes li { background: var(--card); border: 1px dashed var(--line); border-radius: 10px; padding: 8px 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.error { color: var(--warn); font-size: 14px; min-height: 1.4em; }
h3 { font-size: 14px; margin: 0; }
${PORTAL_FORMAT_STYLE}`;

/** The page's own script. It builds everything with textContent, so nothing a bot or a person wrote is ever read as markup. */
const SCRIPT = `
(function () {
  "use strict";
${PORTAL_FORMAT_SCRIPT}
  var W = JSON.parse(document.getElementById("words").textContent);
  var API = location.pathname.replace(/\\/+$/, "");
  var app = document.getElementById("app");
  var me = null, shares = [], open = null, timer = 0, mark = "", notesShown = "", generation = 0, poke = null;

  function t(key, params) {
    return String(W[key] || "").replace(/\\{(\\w+)\\}/g, function (m, name) { return params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : m; });
  }
  function el(tag, cls, text) { var node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function call(method, path, body) {
    // The session is a cookie this script cannot read; the browser sends it to this page's own address and nowhere else.
    var headers = { accept: "application/json", "x-portal-cookie": "1" };
    if (body !== undefined) headers["content-type"] = "application/json";
    return fetch(API + path, { method: method, headers: headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", credentials: "same-origin", referrerPolicy: "no-referrer" })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, body: data || {} }; }); })
      .catch(function () { return { status: 0, body: { code: "offline" } }; });
  }
  var REFUSALS = { busy: "busy", paused: "paused", unavailable: "unavailable", "try-again": "tryAgain", "too-long": "tooLong", "too-many": "tooMany", offline: "offline", "not-found": "gone" };
  function refusal(out) { return t(REFUSALS[out.body.code] || (out.status === 429 ? "tooMany" : "tryAgain")); }

  function stop() { generation += 1; poke = null; if (timer) { clearTimeout(timer); timer = 0; } }
  function message(key) { stop(); open = null; clear(app); app.appendChild(el("p", "center", t(key))); }
  function signedOut(key) { me = null; message(key); }

  function header(title, sub) {
    var bar = el("header");
    var h = el("h1", "", title);
    if (sub) { h.appendChild(document.createTextNode(" ")); h.appendChild(el("span", "sub", sub)); }
    bar.appendChild(h);
    if (me) {
      var who = el("span", "who", t("signedInAs", { email: me.email }));
      who.title = me.email;
      bar.appendChild(who);
    }
    var out = el("button", "", t("signOut"));
    out.type = "button";
    out.addEventListener("click", function () { call("POST", "/sign-out").then(function () { signedOut("signedOut"); }); });
    bar.appendChild(out);
    return bar;
  }

  function list() {
    stop(); open = null; clear(app);
    app.appendChild(header(t("title")));
    if (!shares.length) { app.appendChild(el("p", "center", t("nothingShared"))); return; }
    var ul = el("ul", "list");
    shares.forEach(function (share) {
      var li = el("li");
      var button = el("button");
      button.type = "button";
      button.appendChild(el("div", "", share.title));
      button.appendChild(el("div", "sub", t("withAssistant", { assistant: share.assistant })));
      button.addEventListener("click", function () { show(share); });
      li.appendChild(button);
      ul.appendChild(li);
    });
    app.appendChild(ul);
  }

  function lineNode(line, share) {
    if (line.notice) return el("div", "notice", t("noAnswer"));
    if (line.activity) return el("div", "quiet", line.activity);
    if (line.goal) {
      var card = el("div", "goal");
      card.appendChild(el("h2", "", line.goal.objective));
      card.appendChild(el("div", "sub", t("goalProgress", { done: line.goal.done, total: line.goal.total })));
      var ul = el("ul");
      (line.goal.items || []).forEach(function (item) {
        var li = el("li", item.status === "done" ? "done" : item.status === "cancelled" ? "cancelled" : "");
        li.appendChild(el("span", "mark", item.status === "done" ? "\\u2713" : item.status === "doing" ? "\\u25B8" : item.status === "cancelled" ? "\\u2013" : "\\u25CB"));
        li.appendChild(el("span", "", item.text));
        ul.appendChild(li);
      });
      card.appendChild(ul);
      return card;
    }
    var wrap = el("div", "line " + (line.from === "you" ? "you" : "them"));
    wrap.appendChild(el("div", "from", line.from === "you" ? t("you") : line.from === "team" ? t("team") : share.assistant));
    if (line.from === "you") wrap.appendChild(el("div", "text", line.text));
    else { var said = el("div", "text rich"); format(said, line.text); wrap.appendChild(said); }
    return wrap;
  }

  function show(share) {
    stop(); open = share; mark = ""; notesShown = ""; clear(app);
    var mine = generation;
    var bar = header(share.title, t("withAssistant", { assistant: share.assistant }));
    app.appendChild(bar);
    if (shares.length > 1) {
      var back = el("button", "link", "\\u2190 " + t("back"));
      back.type = "button";
      back.addEventListener("click", function () { load(); });
      app.appendChild(back);
    }
    var lines = el("div", "lines");
    lines.setAttribute("aria-live", "polite");
    var working = el("div", "quiet");
    app.appendChild(lines);
    app.appendChild(working);

    function refresh() {
      if (mine !== generation) return;
      if (!share.can.view) return;
      call("GET", "/shares/" + share.id + "/messages" + (mark ? "?since=" + encodeURIComponent(mark) : "")).then(function (out) {
        if (mine !== generation) return;
        if (out.status === 401) return signedOut("signedOut");
        if (out.status === 404) return gone();
        // The owner changed what this person may do here: draw the page again for the new choice.
        if (out.status === 200 && out.body.can && (out.body.can.chat !== share.can.chat || out.body.can.comment !== share.can.comment)) return load();
        if (out.status === 200) {
          var atEnd = window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
          // "same": the page already shows what the server has, so only whether the assistant is answering can have changed.
          if (!out.body.same) {
            mark = out.body.mark || "";
            clear(lines);
            if (out.body.earlier) lines.appendChild(el("p", "quiet", t("earlier")));
            if (!out.body.lines.length) lines.appendChild(el("p", "quiet", t("empty")));
            out.body.lines.forEach(function (line) { lines.appendChild(lineNode(line, share)); });
          }
          working.textContent = out.body.working ? t("working", { assistant: share.assistant }) : "";
          if (atEnd) window.scrollTo(0, document.body.scrollHeight);
        }
        timer = setTimeout(function () { timer = 0; refresh(); }, out.status === 200 && out.body.working ? 1500 : document.hidden ? 15000 : 4000);
      });
    }
    function gone() { message("gone"); setTimeout(load, 2500); }
    // Coming back to the tab reads at once instead of waiting out the slow timer. A read already on its way is left alone.
    poke = function () { if (timer) { clearTimeout(timer); timer = 0; refresh(); } };

    if (!share.can.view) lines.appendChild(el("p", "quiet", t("commentOnly")));

    if (share.can.chat) {
      var box = el("div", "box");
      var row = el("div", "row");
      var input = el("textarea");
      input.rows = 2;
      input.maxLength = 20000;
      input.placeholder = t("write", { assistant: share.assistant });
      input.setAttribute("aria-label", input.placeholder);
      var send = el("button", "main", t("send"));
      send.type = "button";
      var error = el("div", "error");
      error.setAttribute("role", "status");
      function submit() {
        var text = input.value.trim();
        if (!text || send.disabled) return;
        send.disabled = true; error.textContent = "";
        call("POST", "/shares/" + share.id + "/messages", { text: text }).then(function (out) {
          if (mine !== generation) return;
          send.disabled = false;
          if (out.status === 401) return signedOut("signedOut");
          if (out.status === 404) return gone();
          if (out.status !== 202) { error.textContent = refusal(out); return; }
          input.value = "";
          if (poke) poke();
        });
      }
      send.addEventListener("click", submit);
      input.addEventListener("keydown", function (event) { if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); submit(); } });
      row.appendChild(input); row.appendChild(send);
      box.appendChild(row); box.appendChild(error);
      app.appendChild(box);
    } else if (share.can.view && !share.can.comment) {
      app.appendChild(el("p", "quiet", t("viewOnly")));
    }

    if (share.can.comment) {
      var notes = el("div", "box");
      notes.appendChild(el("h3", "", t("notesTitle")));
      notes.appendChild(el("div", "sub", t("notesHint")));
      var mineNotes = el("ul", "notes");
      notes.appendChild(mineNotes);
      var noteRow = el("div", "row");
      var noteInput = el("textarea");
      noteInput.rows = 2;
      noteInput.maxLength = 4000;
      noteInput.placeholder = t("note");
      noteInput.setAttribute("aria-label", noteInput.placeholder);
      var noteSend = el("button", "", t("noteSend"));
      noteSend.type = "button";
      var noteError = el("div", "error");
      noteError.setAttribute("role", "status");
      function loadNotes() {
        call("GET", "/shares/" + share.id + "/comments").then(function (out) {
          if (mine !== generation || out.status !== 200) return;
          var json = JSON.stringify(out.body);
          if (json === notesShown) return;
          notesShown = json;
          clear(mineNotes);
          out.body.comments.forEach(function (comment) { mineNotes.appendChild(el("li", "", comment.text)); });
        });
      }
      noteSend.addEventListener("click", function () {
        var text = noteInput.value.trim();
        if (!text || noteSend.disabled) return;
        noteSend.disabled = true; noteError.textContent = "";
        call("POST", "/shares/" + share.id + "/comments", { text: text }).then(function (out) {
          if (mine !== generation) return;
          noteSend.disabled = false;
          if (out.status === 401) return signedOut("signedOut");
          if (out.status === 404) return gone();
          if (out.status !== 201) { noteError.textContent = refusal(out); return; }
          noteInput.value = "";
          loadNotes();
        });
      });
      noteRow.appendChild(noteInput); noteRow.appendChild(noteSend);
      notes.appendChild(noteRow); notes.appendChild(noteError);
      app.appendChild(notes);
      loadNotes();
    }
    refresh();
  }

  function load() {
    stop();
    var mine = generation;
    call("GET", "/shares").then(function (out) {
      if (mine !== generation) return;
      if (out.status === 401) return signedOut("signedOut");
      if (out.status !== 200) { message(out.status === 0 ? "offline" : out.status === 429 ? "tooMany" : "tryAgain"); timer = setTimeout(load, 8000); return; }
      shares = out.body.shares || [];
      if (shares.length === 1) show(shares[0]); else list();
    });
  }

  // "without": what to say when there is no session, which differs for someone who just opened a link that did not work.
  function start(without) {
    call("GET", "/me").then(function (out) {
      if (out.status === 401) return signedOut(without);
      if (out.status === 0) return message("offline");
      if (out.status === 429) return message("tooMany");
      if (out.status === 200) me = out.body;
      load();
    });
  }

  // The token arrives after the #, which the browser never sends anywhere. It is used once and taken out of the address.
  // A link opened in a tab that already shows this page changes only what follows the #, so the page is not loaded again.
  function arrive() {
    var token = (/[#&]t=([\\w-]+)/.exec(location.hash) || [])[1];
    if (!token) return false;
    try { history.replaceState(null, "", location.pathname); } catch (e) { location.hash = ""; }
    stop();
    message("opening");
    call("POST", "/accept", { token: token }).then(function (out) {
      if (out.status === 0) return message("offline");
      if (out.status === 429) return message("tooMany");
      // A link that was already used may be this browser's own: if it still holds a session, that is where it goes.
      start(out.status === 200 ? "signedOut" : "linkInvalid");
    });
    return true;
  }
  if (!arrive()) start("signedOut");
  window.addEventListener("hashchange", arrive);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && poke) poke(); });
})();
`;

/** The client's whole page: one document, nothing fetched from anywhere else, every word from the language packs. */
export function portalPage(language: string | undefined, nonce: string): string {
  const words = Object.fromEntries(PORTAL_WORDS.map((key) => [key.slice("server.portal.".length), serverLine(language, key)]));
  return `<!doctype html>
<html lang="${escapeHtml(language ?? "en")}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(words.title ?? "")}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<main id="app"><noscript><p class="center">${escapeHtml(words.needsScript ?? "")}</p></noscript></main>
<script type="application/json" id="words">${inert(words)}</script>
<script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>
`;
}
