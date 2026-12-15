import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchSpacing } from '../header.js';

let fire: () => void = () => undefined;
class FakeObserver {
  constructor(cb: () => void) {
    fire = cb;
  }
  observe(): void {}
  disconnect(): void {}
}

describe('watchSpacing', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('marks the box while the probe is taller than its own line height, and unmarks it when it is not', () => {
    vi.stubGlobal('ResizeObserver', FakeObserver);
    const box = document.createElement('div');
    const stop = watchSpacing(box);
    const probe = box.querySelector<HTMLElement>('[data-cg-probe]')!;
    expect(probe.getAttribute('aria-hidden')).toBe('true');
    let height = 19;
    Object.defineProperty(probe, 'offsetHeight', { get: () => height });
    fire();
    expect(box.hasAttribute('data-cg-spaced')).toBe(false);
    height = 24;
    fire();
    expect(box.hasAttribute('data-cg-spaced')).toBe(true);
    height = 19;
    fire();
    expect(box.hasAttribute('data-cg-spaced')).toBe(false);
    stop();
    expect(box.querySelector('[data-cg-probe]')).toBeNull();
  });

  it('adds one probe to a box, however many ask', () => {
    vi.stubGlobal('ResizeObserver', FakeObserver);
    const box = document.createElement('div');
    watchSpacing(box);
    watchSpacing(box);
    expect(box.querySelectorAll('[data-cg-probe]')).toHaveLength(1);
  });

  it('does nothing without a ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const box = document.createElement('div');
    watchSpacing(box)();
    expect(box.childElementCount).toBe(0);
  });
});
