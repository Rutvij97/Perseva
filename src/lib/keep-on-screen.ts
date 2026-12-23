import { useLayoutEffect, type RefObject } from "react";

const EDGE = 8;

/** Opens a floating box at a point, moved in just enough to stay whole inside the window. */
export function keepOnScreen(element: HTMLElement, point: { left: number; top: number }): void {
  // The layout size, not the drawn one: a box that is still growing in draws smaller than it ends up.
  element.style.left = `${Math.max(EDGE, Math.min(point.left, window.innerWidth - element.offsetWidth - EDGE))}px`;
  element.style.top = `${Math.max(EDGE, Math.min(point.top, window.innerHeight - element.offsetHeight - EDGE))}px`;
}

/** keepOnScreen for as long as the box is shown, through its own changes of height and the window's. */
export function useKeepOnScreen(ref: RefObject<HTMLElement | null>, point: { x: number; y: number } | null | undefined): void {
  useLayoutEffect(() => {
    if (!point) return;
    const place = () => { if (ref.current) keepOnScreen(ref.current, { left: point.x, top: point.y }); };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  });
}
