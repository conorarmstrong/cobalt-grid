/** Distance, in drawn pixels, from an edge inside which scrolling starts */
export const EDGE_ZONE = 32;
/** Fastest scroll, in laid out pixels a second */
export const MAX_SPEED = 2400;

/** Scroll speed, in pixels a second, for a pointer `depth` pixels into the edge zone or past the edge. A short push moves a row at a time. */
export function edgeSpeed(depth: number): number {
  if (!(depth > 0)) return 0;
  return Math.min(MAX_SPEED, 40 + depth * 6 + depth * depth * 0.35);
}

/** How far a point is into an edge zone: negative near or past `lo`, positive near or past `hi`, and 0 when clear of both. */
export function edgeDepth(pos: number, lo: number, hi: number, zone = EDGE_ZONE): number {
  if (pos < lo + zone) return -(lo + zone - pos);
  if (pos > hi - zone) return pos - (hi - zone);
  return 0;
}

/** The signed speed for a signed depth */
export function signedSpeed(depth: number): number {
  return depth < 0 ? -edgeSpeed(-depth) : edgeSpeed(depth);
}

/** The area a pointer may be in before the grid scrolls, in client pixels: the body between the header and the pinned bottom rows */
export interface ScrollArea {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * How far to scroll for one frame of `dt` milliseconds, in laid out pixels. `zoom` is how much larger the grid is drawn than laid
 * out. The zone is in drawn pixels, so a zoomed grid starts scrolling at the same distance on the screen.
 */
export function scrollStep(x: number, y: number, area: ScrollArea, dt: number, zoom = 1): { dx: number; dy: number } {
  const k = dt / 1000 / (zoom || 1);
  return { dx: signedSpeed(edgeDepth(x, area.left, area.right)) * k, dy: signedSpeed(edgeDepth(y, area.top, area.bottom)) * k };
}
