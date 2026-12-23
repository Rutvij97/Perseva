import { useEffect, useState } from "react";

const FIELD = 'input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"]), textarea, [contenteditable="true"]';

/** A keyboard takes at least a quarter of the screen; a browser's own bars take less. */
export function keyboardOpen(height: number, tallest: number, typing: boolean): boolean {
  return typing && height < tallest * 0.75;
}

/** Whether a phone's on-screen keyboard covers the foot of the page. */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    let width = view.width;
    let tallest = view.height;
    const read = () => {
      if (view.width !== width) { width = view.width; tallest = view.height; }
      tallest = Math.max(tallest, view.height);
      setOpen(keyboardOpen(view.height, tallest, document.activeElement?.matches(FIELD) === true));
    };
    view.addEventListener("resize", read);
    return () => view.removeEventListener("resize", read);
  }, []);
  return open;
}
