// Copyright (c) 2026 the Perseva authors.
const POPUPS = '[role="menu"], [role="listbox"]';
/** `dialog[open]` is the native element, which carries no role attribute; a conversation's own actions are a group that
 * opens over the list like a menu and closes on Escape. */
const LAYERS = `${POPUPS}, [role="dialog"], [role="alertdialog"], dialog[open], [data-thread-overlay]`;

const showing = (layer: HTMLElement) => layer.getClientRects().length > 0;

/** The topmost menu, list or pop-up open over the page, when there is one. Every such surface here is drawn only while
 * open and later ones sit above earlier ones, so the last one showing is the one on top. */
export function topLayer(doc: Document): HTMLElement | null {
  return [...doc.querySelectorAll<HTMLElement>(LAYERS)].filter(showing).at(-1) ?? null;
}

/** A menu or a list: it belongs to the control that opened it, which usually keeps the focus and owns its keys. */
export function isPopup(layer: Element): boolean {
  return layer.matches(POPUPS);
}

export function popupOpen(doc: Document): boolean {
  return [...doc.querySelectorAll<HTMLElement>(POPUPS)].some(showing);
}

/** Whether this node is in a menu, list or pop-up, or is one. */
export function inLayer(node: EventTarget | null): boolean {
  return node instanceof Element && node.closest(LAYERS) !== null;
}

/** A pop-up drawn inside another one, such as a confirmation in a settings page. */
export function nestedLayer(layer: Element): boolean {
  return layer.parentElement?.closest(LAYERS) != null;
}
