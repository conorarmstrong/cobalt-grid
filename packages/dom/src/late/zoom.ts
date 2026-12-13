import { late } from '../late.js';
import type { RowScale } from '../layout.js';

/**
 * Zooming can change how the scroll bar maps onto the rows, so the rows are put back where they were. Returns the scroll position and
 * the scale after the host is moved.
 */
function restore(host: HTMLElement, chrome: number, total: number, bodyHeight: number, zoom: number, scale: RowScale, lastVirtualTop: number, computeRowScale: (total: number, body: number, top: number, zoom: number) => RowScale): { scrollTop: number; scale: RowScale } {
  const body = Math.max(0, host.clientHeight - chrome);
  host.scrollTop = scale.scaled ? (lastVirtualTop * (scale.canvasHeight - body)) / Math.max(1, total - body) : lastVirtualTop;
  const scrollTop = host.scrollTop;
  return { scrollTop, scale: computeRowScale(total, bodyHeight, scrollTop, zoom) };
}

export const zoom = { restore };
export type ZoomPath = typeof zoom;

late.zoom = zoom;
