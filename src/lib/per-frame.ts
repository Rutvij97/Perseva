/** Calls `measure` when the window resizes or anything scrolls, at most once a frame. Returns what stops it. */
export function whenViewMoves(measure: (event?: Event) => void): () => void {
  let frame = 0;
  let latest: Event;
  const later = (event: Event) => {
    latest = event;
    frame ||= requestAnimationFrame(() => { frame = 0; measure(latest); });
  };
  window.addEventListener("resize", later);
  window.addEventListener("scroll", later, true);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", later);
    window.removeEventListener("scroll", later, true);
  };
}
