// A closed dialog leaves a fading copy of itself in the page for a moment. A test looks at the page right after the
// close, so there the copy is off; the test of the copy itself turns it back on.
if (typeof Element !== "undefined") Object.defineProperty(Element.prototype, "animate", { configurable: true, writable: true, value: undefined });
