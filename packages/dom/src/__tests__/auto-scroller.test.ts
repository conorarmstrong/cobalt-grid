import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutoScroller, scrollArea } from '../gestures/auto-scroll.js';

let frames: Array<(t: number) => void> = [];
let now = 0;

beforeEach(() => {
  frames = [];
  now = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => frames.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => vi.unstubAllGlobals());

/** A scroll area 400 by 300 at the origin, with a 30px header */
function box() {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON() {} }) as DOMRect;
  Object.defineProperty(el, 'offsetWidth', { value: 400 });
  Object.defineProperty(el, 'clientWidth', { value: 400 });
  Object.defineProperty(el, 'offsetHeight', { value: 300 });
  Object.defineProperty(el, 'clientHeight', { value: 300 });
  document.body.appendChild(el);
  return el;
}

const run = (ms: number) => {
  now += ms;
  const f = frames.splice(0);
  for (const cb of f) cb(now);
};

describe('createAutoScroller', () => {
  const insets = () => ({ top: 30, right: 0, bottom: 0, left: 0 });

  it('scrolls down while the pointer is past the bottom edge, and tells the caller', () => {
    const el = box();
    const seen: Array<[number, number, boolean]> = [];
    const s = createAutoScroller({ el, insets, scale: () => 1, rowRatio: () => 1, onFrame: (x, y, scrolled) => seen.push([x, y, scrolled]) });
    s.start(200, 320);
    run(16);
    run(16);
    expect(el.scrollTop).toBeGreaterThan(0);
    expect(seen.at(-1)![2]).toBe(true);
    // The pointer given back is held inside the area
    expect(seen.at(-1)![1]).toBeLessThan(300);
    expect(s.running).toBe(true);
    s.stop();
    expect(s.running).toBe(false);
  });

  it('does not scroll sideways on a vertical only scroller, and not at all in the middle', () => {
    const el = box();
    const s = createAutoScroller({ el, axes: 'y', insets, scale: () => 1, rowRatio: () => 1, onFrame: () => undefined });
    s.start(5, 150);
    run(16);
    run(16);
    expect(el.scrollLeft).toBe(0);
    expect(el.scrollTop).toBe(0);
    s.stop();
  });

  it('keeps the pinned parts out of the area', () => {
    const area = scrollArea(box(), 1, { top: 30, right: 20, bottom: 10, left: 40 }, false);
    expect(area).toEqual({ left: 40, right: 380, top: 30, bottom: 290 });
  });
});
