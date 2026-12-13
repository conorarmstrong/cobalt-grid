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

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface AutoScrollOptions {
  /** The scrolling element */
  el: HTMLElement;
  /** Which directions may scroll. Default both. */
  axes?: 'x' | 'y' | 'both';
  /** Drawn pixels covered by pinned columns and rows and the header, on each side of the scroll area */
  insets: () => Insets;
  /** How much larger the element is drawn than laid out: its zoom and any `scale()` around it */
  scale: () => number;
  /** Rows of the sheet that one pixel of the scroll bar covers. More than 1 when a huge sheet is scaled to fit. */
  rowRatio: () => number;
  /** Called every frame with the pointer, held inside the scroll area, so a caller can find the cell there */
  onFrame: (x: number, y: number, scrolled: boolean) => void;
}

export interface AutoScroller {
  /** Begins scrolling for a pointer at `x`, `y` */
  start: (x: number, y: number) => void;
  /** Tells the scroller where the pointer is now */
  move: (x: number, y: number) => void;
  stop: () => void;
  readonly running: boolean;
}

/** The area the pointer stays in, in drawn pixels: the scroll area without its bars and pinned parts. */
export function scrollArea(el: HTMLElement, scale: number, inset: Insets, rtl: boolean) {
  const rect = el.getBoundingClientRect();
  const bar = Math.max(0, el.offsetWidth - el.clientWidth - (el.clientLeft || 0) * 2) * scale;
  const barY = Math.max(0, el.offsetHeight - el.clientHeight - (el.clientTop || 0) * 2) * scale;
  return {
    left: rect.left + inset.left + (rtl ? bar : 0),
    right: rect.right - inset.right - (rtl ? 0 : bar),
    top: rect.top + inset.top,
    bottom: rect.bottom - inset.bottom - barY,
  };
}

/**
 * Scrolls an element while the pointer is at or past one of its edges, faster the further it is.
 * Directions are those of the screen, so it is right for right to left. The speed is in sheet pixels, so zoom
 * does not change how quickly rows go by, and a scaled sheet of millions of rows moves at the same rows a second.
 */
export function createAutoScroller(opts: AutoScrollOptions): AutoScroller {
  let raf = 0;
  let last = 0;
  let px = 0;
  let py = 0;
  let carryX = 0;
  let carryY = 0;
  let active = false;

  const frame = (now: number) => {
    raf = 0;
    if (!active) return;
    const dt = Math.min(64, now - last) / 1000;
    last = now;
    const { el } = opts;
    const scale = opts.scale();
    const rtl = getComputedStyle(el).direction === 'rtl';
    const area = scrollArea(el, scale, opts.insets(), rtl);
    const axes = opts.axes ?? 'both';
    const dx = axes === 'y' ? 0 : signedSpeed(edgeDepth(px, area.left, area.right)) * dt;
    const dy = axes === 'x' ? 0 : signedSpeed(edgeDepth(py, area.top, area.bottom)) * dt;
    let scrolled = false;
    // Scroll bar pixels: sheet pixels, less the rows a scaled sheet packs into each one
    const ratio = Math.max(1, opts.rowRatio());
    if (dx !== 0) {
      carryX += dx;
      const whole = Math.trunc(carryX);
      if (whole !== 0) {
        carryX -= whole;
        const before = el.scrollLeft;
        el.scrollLeft = before + whole;
        scrolled ||= el.scrollLeft !== before;
      }
    } else carryX = 0;
    if (dy !== 0) {
      carryY += dy / ratio;
      const whole = Math.trunc(carryY);
      if (whole !== 0) {
        carryY -= whole;
        const before = el.scrollTop;
        el.scrollTop = before + whole;
        scrolled ||= el.scrollTop !== before;
      }
    } else carryY = 0;
    const x = Math.min(Math.max(px, area.left + 1), Math.max(area.left + 1, area.right - 1));
    const y = Math.min(Math.max(py, area.top + 1), Math.max(area.top + 1, area.bottom - 1));
    opts.onFrame(x, y, scrolled);
    raf = requestAnimationFrame(frame);
  };

  return {
    start(x, y) {
      px = x;
      py = y;
      if (active) return;
      active = true;
      carryX = 0;
      carryY = 0;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    move(x, y) {
      px = x;
      py = y;
    },
    stop() {
      active = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
    get running() {
      return active;
    },
  };
}
