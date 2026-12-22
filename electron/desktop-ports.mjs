/** The desktop app serves its own page on the first of these that is free; each has its own page storage.
 * They are Perseva's own. The product this one was forked from uses 8799, 18799 and 28799 for the same thing, and the
 * two must be able to run on one computer without either taking the other's port, whichever starts first. */
export const DESKTOP_PORTS = Object.freeze([8979, 18979, 28979]);
/** The relay the desktop app opens when it is the client of another computer: one below each of the above. */
export const DESKTOP_RELAY_PORTS = Object.freeze(DESKTOP_PORTS.map((port) => port - 1));
/** Where the product this one was forked from serves its own page on a desktop. Nothing of Perseva's listens there; they
 * are named so that a bot here is never sent to that app's local server when both run on one computer. */
export const FORKED_FROM_DESKTOP_PORTS = Object.freeze([8799, 18799, 28799]);
