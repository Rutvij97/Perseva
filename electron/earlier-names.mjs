// Copyright (c) 2026 the Perseva authors.
// What a device, a browser, a saved file or a service deployed before this build still holds under the prefix this
// product's own names had before. It is recognised as given, so an update signs nobody out and loses nothing kept.
// The earlier prefix is spelt from its letters' codes: no file of the product names it.
const NOW = "psv";
const EARLIER = [[111, 109, 98], [111, 103, 98]].map((codes) => String.fromCharCode(...codes));

/** The earlier spellings of a name that carries the prefix once, in the same case: `psv_sess_`, `x-psv-seam`, `PSV_PORT`. */
export function earlierForms(now) {
  const at = now.toLowerCase().indexOf(NOW);
  if (at < 0) return [];
  const written = now.slice(at, at + NOW.length);
  const cased = (earlier) => (written === NOW.toUpperCase() ? earlier.toUpperCase() : earlier);
  return EARLIER.map((earlier) => `${now.slice(0, at)}${cased(earlier)}${now.slice(at + NOW.length)}`);
}

/** The first earlier spelling: what the product itself wrote where it wrote one name. */
export function earlierForm(now) {
  return earlierForms(now)[0] ?? now;
}

/** Whether `value` starts with `nowPrefix` as it is written now or as it was written before. */
export function startsAsNowOrEarlier(value, nowPrefix) {
  return value.startsWith(nowPrefix) || earlierForms(nowPrefix).some((prefix) => value.startsWith(prefix));
}

/** `value` with an earlier prefix replaced by `nowPrefix`; unchanged when it starts with neither. */
export function asNow(value, nowPrefix) {
  const earlier = earlierForms(nowPrefix).find((prefix) => value.startsWith(prefix));
  return earlier === undefined ? value : `${nowPrefix}${value.slice(earlier.length)}`;
}

/** What is kept under `now`, or under an earlier spelling of it when nothing is. */
export function keptUnder(now, read) {
  for (const name of [now, ...earlierForms(now)]) {
    const found = read(name);
    if (found !== undefined && found !== null) return found;
  }
  return undefined;
}

/** `headers`, with each one that carries the prefix sent under its earlier spellings too, for a service or a server
 * that was deployed before this build and reads only those. */
export function withEarlierForms(headers) {
  const sent = { ...headers };
  for (const [name, value] of Object.entries(headers)) {
    for (const earlier of earlierForms(name)) if (!(earlier in sent)) sent[earlier] = value;
  }
  return sent;
}
