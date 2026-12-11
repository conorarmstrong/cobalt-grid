/** Smallest and largest zoom */
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;

/** A zoom within the limits, to the nearest percent. Anything that is not a number is 1. */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)) * 100) / 100;
}

/** The zoom after a turn of the wheel: about a tenth for a notch, and less for a touchpad pinch. */
export function wheelZoom(zoom: number, e: { deltaY: number; deltaMode: number }): number {
  const px = e.deltaMode === 0 ? e.deltaY : e.deltaY * 16;
  const next = clampZoom(zoom * Math.exp(-Math.max(-50, Math.min(50, px)) * 0.002));
  if (next !== clampZoom(zoom) || px === 0) return next;
  return clampZoom(zoom + (px < 0 ? 0.01 : -0.01));
}

/**
 * How much larger an element is drawn than it is laid out: the grid's own zoom, and any `zoom` or
 * `scale()` the page puts around it. The mouse moves in drawn pixels and columns are sized in laid out ones.
 */
export function drawnScale(el: HTMLElement | null | undefined): number {
  if (!el || !el.offsetWidth) return 1;
  const scale = el.getBoundingClientRect().width / el.offsetWidth;
  return scale > 0 && Math.abs(scale - 1) > 0.01 ? scale : 1;
}
