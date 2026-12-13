/**
 * Browsers cap element height (Firefox near 17.8M px, Chrome and Safari near
 * 33.5M px). Past this size the grid keeps a fixed-height canvas and maps the
 * scrollbar position onto the full virtual height.
 */
export const MAX_CANVAS_HEIGHT = 10_000_000;

/**
 * The canvas limit at a zoom. Zooming in makes the canvas larger to the browser, so it gets fewer
 * pixels. In Firefox a sticky header in a zoomed element stops near 8.9M px.
 */
export function maxCanvasHeight(zoom: number): number {
  return zoom > 1 ? Math.round(8_000_000 / zoom) : MAX_CANVAS_HEIGHT;
}
/** Scaled mode re-bases row offsets in steps of this many pixels */
export const SCALE_REBASE_STEP = 200_000;

/**
 * How a browser reports `scrollLeft` in a right-to-left scroller.
 * `negative`: 0 at the start (right) edge, negative towards the end (the spec, all modern engines).
 * `positive-from-end`: 0 at the end (left) edge, growing towards the start (old Chrome).
 * `positive-from-start`: 0 at the start edge, growing towards the end (old Edge and IE).
 */
export type RtlScrollType = 'negative' | 'positive-from-end' | 'positive-from-start';

let cachedRtlScrollType: RtlScrollType | null = null;

/** Probes the browser once. Environments with no layout (jsdom) report the spec behaviour. */
export function detectRtlScrollType(): RtlScrollType {
  if (cachedRtlScrollType) return cachedRtlScrollType;
  let type: RtlScrollType = 'negative';
  if (typeof document !== 'undefined' && document.body) {
    const outer = document.createElement('div');
    outer.dir = 'rtl';
    outer.style.cssText = 'position:absolute;top:-9999px;width:4px;height:1px;overflow:scroll;visibility:hidden';
    const inner = document.createElement('div');
    inner.style.cssText = 'width:8px;height:1px';
    outer.appendChild(inner);
    document.body.appendChild(outer);
    if (outer.scrollWidth > outer.clientWidth) {
      if (outer.scrollLeft > 0) {
        type = 'positive-from-end';
      } else {
        outer.scrollLeft = 1;
        type = outer.scrollLeft === 0 ? 'negative' : 'positive-from-start';
      }
    }
    document.body.removeChild(outer);
  }
  cachedRtlScrollType = type;
  return type;
}

export interface ScrollMetrics {
  scrollWidth: number;
  clientWidth: number;
}

/**
 * Distance scrolled from the start edge, never negative. In left-to-right this
 * is `scrollLeft`. In right-to-left the browser differences are removed, so the
 * column maths treats both directions the same way.
 */
export function toLogicalScrollLeft(
  scrollLeft: number,
  rtl: boolean,
  metrics: ScrollMetrics,
  type: RtlScrollType = detectRtlScrollType()
): number {
  if (!rtl) return scrollLeft;
  let v: number;
  if (type === 'negative') v = -scrollLeft;
  else if (type === 'positive-from-end') v = metrics.scrollWidth - metrics.clientWidth - scrollLeft;
  else v = scrollLeft;
  return Math.max(0, v);
}

/** Inverse of `toLogicalScrollLeft`: the value to assign to `scrollLeft`. */
export function toNativeScrollLeft(
  logical: number,
  rtl: boolean,
  metrics: ScrollMetrics,
  type: RtlScrollType = detectRtlScrollType()
): number {
  if (!rtl) return logical;
  if (type === 'negative') return logical === 0 ? 0 : -logical;
  if (type === 'positive-from-end') return metrics.scrollWidth - metrics.clientWidth - logical;
  return logical;
}

/** Which way a physical arrow key moves along the column axis: 1 towards the end, -1 towards the start, 0 for other keys. */
export function columnStepForKey(key: string, rtl: boolean): 1 | -1 | 0 {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return 0;
  return (key === 'ArrowRight') !== rtl ? 1 : -1;
}

/** Escapes text for HTML element content. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
