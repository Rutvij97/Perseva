const fs = require("node:fs");
const path = require("node:path");

const ENGLISH_PACK = path.join(__dirname, "..", "src", "locales", "en.json");
const SHARED_KEYS = new Set(["place.local", "rail.thisComputer", "rail.thisMac", "rail.thisPc", "rail.remove", "cloudHome.tryAgain", "computer.windows.start", "mcp.turnOn", "cloudSetup.myCloud", "computer.badge.local", "room.aBot"]);
const kept = (key) => key.startsWith("native.") || key.startsWith("teamMove.") || SHARED_KEYS.has(key);

function readPack(file, files) {
  try {
    const all = JSON.parse(files.readFileSync(file, "utf8"));
    return Object.fromEntries(Object.entries(all).filter(([key, value]) => kept(key) && typeof value === "string"));
  } catch {
    return {};
  }
}

function fill(template, params) {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => (Object.hasOwn(params, name) ? String(params[name]) : match));
}

/** Main's own words, read once from the page's catalogue. `system` is this computer's locale tag: it decides only how
 * dates and numbers are written, and only when it is a kind of English. */
function createNativeText({ file = ENGLISH_PACK, system = () => "", files = fs } = {}) {
  let pack = null;
  return {
    t(key, params) {
      pack ??= readPack(file, files);
      return fill(pack[key] ?? key, params);
    },
    intlTag() {
      try {
        const [tag] = Intl.getCanonicalLocales(String(system() ?? ""));
        if (tag && /^en(?:-|$)/i.test(tag)) return tag;
      } catch {}
      return "en";
    },
    listFormat(names) {
      return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "";
    },
  };
}

const englishText = createNativeText();

module.exports = { createNativeText, englishText };
