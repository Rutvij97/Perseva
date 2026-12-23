import { useEffect, useLayoutEffect, type RefObject } from "react";

import { reducedMotion } from "@/lib/reduced-motion";

const PHONE = "(max-width: 767.98px)";
const FADE_MS = 120;
const SHEET_MS = 180;
const HANDLE_ZONE = 32;
const CLOSE_PX = 96;
const FLICK_PX_PER_MS = 0.6;
const MARKERS = /^(id|name|role|for|autofocus|aria-.+|data-(?!dialog$|settings-).+)$/;

/** A copy that looks like the dialog and is nothing else: no id, name or role for a person, a script or a test to find. */
function stillCopy(node: HTMLElement): HTMLElement {
  const copy = node.cloneNode(true) as HTMLElement;
  for (const element of [copy, ...copy.querySelectorAll("*")]) {
    if (element.closest("svg")) continue;
    for (const name of element.getAttributeNames()) if (MARKERS.test(name)) element.removeAttribute(name);
  }
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  const box = node.getBoundingClientRect();
  Object.assign(copy.style, {
    position: "fixed", inset: "auto", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
    animation: "none", pointerEvents: "none",
  });
  return copy;
}

function keepFieldsAndScroll(from: HTMLElement, to: HTMLElement): void {
  const sources = from.querySelectorAll<HTMLElement>("*");
  to.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
    const source = sources[index];
    if (!source) return;
    element.style.animation = "none";
    if (source.scrollTop) element.scrollTop = source.scrollTop;
    if ((source instanceof HTMLInputElement && source.type !== "file") || source instanceof HTMLTextAreaElement || source instanceof HTMLSelectElement) {
      (element as HTMLInputElement).value = source.value;
    }
  });
}

/** Fades a dialog out after its owner has already removed it, so no owner holds a closing state. */
export function useExitMotion(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    return () => {
      if (!node.isConnected || typeof node.animate !== "function" || reducedMotion()) return;
      const sheet = node.dataset.dialog === "sheet" && window.matchMedia(PHONE).matches;
      const copy = stillCopy(node);
      queueMicrotask(() => {
        if (node.isConnected) return;
        document.body.append(copy);
        keepFieldsAndScroll(node, copy);
        const duration = sheet ? SHEET_MS : FADE_MS;
        if (sheet) copy.querySelector(".ui-modal")?.animate({ transform: "translateY(100%)" }, { duration, easing: "ease-in", fill: "forwards" });
        setTimeout(() => copy.remove(), duration + 60);
        copy.animate({ opacity: 0 }, { duration, easing: "ease-in", fill: "forwards" });
      });
    };
  }, [ref]);
}

/** On a phone a sheet follows a finger pulling its handle; far or fast enough, it closes as Escape does. */
export function useSheetDrag(ref: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const scrim = ref.current;
    if (!scrim || !enabled) return;
    let drag: { panel: HTMLElement; y: number; at: number; by: number } | null = null;
    const start = (event: TouchEvent) => {
      const target = event.target as Element;
      const panel = target.closest<HTMLElement>(".ui-modal, .glass-popup");
      const touch = event.touches[0];
      if (!panel || !touch || event.touches.length > 1 || !window.matchMedia(PHONE).matches) return;
      if (target.closest("button, a, input, textarea, select") || touch.clientY - panel.getBoundingClientRect().top > HANDLE_ZONE) return;
      drag = { panel, y: touch.clientY, at: event.timeStamp, by: 0 };
    };
    const move = (event: TouchEvent) => {
      if (!drag) return;
      event.preventDefault();
      drag.by = Math.max(0, event.touches[0]!.clientY - drag.y);
      drag.panel.style.translate = `0 ${drag.by}px`;
    };
    const end = (event: TouchEvent) => {
      if (!drag) return;
      const { panel, by, at } = drag;
      drag = null;
      const fast = by > 24 && by / Math.max(1, event.timeStamp - at) > FLICK_PX_PER_MS;
      if (event.type === "touchend" && (by > CLOSE_PX || fast)) panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      requestAnimationFrame(() => {
        if (!panel.isConnected) return;
        panel.style.translate = "";
        if (!reducedMotion()) panel.animate([{ translate: `0 ${by}px` }, { translate: "0 0" }], { duration: SHEET_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
      });
    };
    scrim.addEventListener("touchstart", start, { passive: true });
    scrim.addEventListener("touchmove", move, { passive: false });
    scrim.addEventListener("touchend", end);
    scrim.addEventListener("touchcancel", end);
    return () => {
      scrim.removeEventListener("touchstart", start);
      scrim.removeEventListener("touchmove", move);
      scrim.removeEventListener("touchend", end);
      scrim.removeEventListener("touchcancel", end);
    };
  }, [ref, enabled]);
}
