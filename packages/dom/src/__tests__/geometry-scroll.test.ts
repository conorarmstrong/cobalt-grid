import { describe, expect, it } from 'vitest';
import { geometry, type GeoCtx } from '../late/geometry.js';

/** A host that reports the scroll position the way a browser does, and nothing else the step reads */
function ctxOf(rtl: boolean, scrollLeft: number): { c: GeoCtx<Record<string, unknown>>; host: { scrollLeft: number; scrollTop: number } } {
  const host = { scrollLeft, scrollTop: 0, scrollWidth: 2000, clientWidth: 400 };
  const geo = { scale: { scaled: false, ratio: 1 } };
  return { c: { host, geo, rtl } as unknown as GeoCtx<Record<string, unknown>>, host };
}

describe('scrollBy', () => {
  it('moves towards the right of the screen with a positive step, left to right', () => {
    const { c, host } = ctxOf(false, 100);
    geometry.scrollBy(c, 30, 0);
    expect(host.scrollLeft).toBe(130);
  });

  it('moves towards the left of the screen with a negative step, which is towards the end, right to left', () => {
    const { c, host } = ctxOf(true, -100);
    geometry.scrollBy(c, -30, 0);
    expect(host.scrollLeft).toBe(-130);
  });

  it('moves back towards the start with a positive step, right to left, and stops at the start', () => {
    const { c, host } = ctxOf(true, -100);
    geometry.scrollBy(c, 30, 0);
    expect(host.scrollLeft).toBe(-70);
    geometry.scrollBy(c, 500, 0);
    expect(host.scrollLeft).toBe(0);
  });
});
