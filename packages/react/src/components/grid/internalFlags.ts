/**
 * Switches the tests set before a grid mounts. They are not options of the grid. A page that has no layout engine (jsdom) draws the first
 * rows at once when `syncFirstPaint` is on, so a test can read them without waiting for a frame.
 */
export interface InternalFlags {
  syncFirstPaint?: boolean;
}

export function internalFlags(): InternalFlags {
  return (globalThis as { __COBALT_INTERNAL__?: InternalFlags }).__COBALT_INTERNAL__ ?? {};
}
