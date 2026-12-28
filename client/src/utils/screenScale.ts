import { isMemoryConstrainedDevice } from "./device";

/** Pixel ceilings grow with the tighter viewport axis above 1920×1080. */
export function screenScale(): number {
  if (typeof window === "undefined") return 1;
  return Math.max(1, Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
}

/** The scale an element's badges and peeks paint at: the number behind CSS's `var(--deco-scale, var(--screen-scale))`. */
export function decorationScale(element: Element): number {
  const style = getComputedStyle(element);
  return Number.parseFloat(style.getPropertyValue("--deco-scale"))
    || Number.parseFloat(style.getPropertyValue("--screen-scale"))
    || 1;
}

/** A background tab may resume without receiving intermediate resize events.
 * Android also emits resize/visualViewport/fullscreen events in bursts as the
 * browser chrome returns. At most one measurement per paint on phones keeps
 * intermediate viewport dimensions from triggering repeated board layouts. */
export function observeViewportSize(measure: () => void): () => void {
  const coalesce = isMemoryConstrainedDevice();
  let frame: number | null = null;
  const valid = () => !document.hidden && window.innerWidth > 0 && window.innerHeight > 0;
  const run = () => {
    frame = null;
    if (valid()) measure();
  };
  const schedule = () => {
    if (!valid()) return;
    if (!coalesce) {
      measure();
      return;
    }
    if (frame === null) frame = window.requestAnimationFrame(run);
  };
  // Initial sync is necessary to render the first layout; subsequent mobile
  // lifecycle changes go through a paint boundary.
  measure();
  window.addEventListener("resize", schedule);
  window.addEventListener("pageshow", schedule);
  document.addEventListener("visibilitychange", schedule);
  document.addEventListener("fullscreenchange", schedule);
  const viewport = window.visualViewport;
  if (coalesce) viewport?.addEventListener("resize", schedule);
  return () => {
    window.removeEventListener("resize", schedule);
    window.removeEventListener("pageshow", schedule);
    document.removeEventListener("visibilitychange", schedule);
    document.removeEventListener("fullscreenchange", schedule);
    if (coalesce) viewport?.removeEventListener("resize", schedule);
    if (frame !== null) window.cancelAnimationFrame(frame);
  };
}
