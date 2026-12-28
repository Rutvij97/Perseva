// Copyright (c) 2026 the Perseva authors.
// A setting given under the prefix this product's settings had before they were named for it still applies: a service
// unit, a compose file or a shell profile written then keeps working. Each is moved to its name now, never copied, so
// nothing that clears Perseva's settings out of a bot's shell has a second name to miss. Import first, before any
// module that reads a setting while it loads.
const NOW = "PSV_";
const EARLIER = [[79, 77, 66], [79, 71, 66]].map((codes) => `${String.fromCharCode(...codes)}_`);

/** The names moved, as they are now. A setting already given under its name now wins. */
export function adoptEarlierSettings(env = process.env) {
  const moved = [];
  for (const prefix of EARLIER) {
    for (const name of Object.keys(env)) {
      if (!name.startsWith(prefix) || name.length === prefix.length) continue;
      const now = `${NOW}${name.slice(prefix.length)}`;
      if (env[now] === undefined) { env[now] = env[name]; moved.push(now); }
      delete env[name];
    }
  }
  return moved;
}

adoptEarlierSettings();
