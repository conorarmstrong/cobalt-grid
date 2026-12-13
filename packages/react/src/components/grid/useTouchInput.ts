import { useEffect, useRef, useState } from 'react';
import { touchPart } from '../lazyParts.js';
import type { TouchInputOptions } from './touchInput.js';

/**
 * Touch and pen input, and edge scrolling. It downloads once the page is quiet, or at once when the first
 * finger lands, so the grid itself can appear sooner.
 */
export function useTouchInput<T>(opts: TouchInputOptions<T>): { touch: boolean } {
  const [touch, setTouch] = useState(false);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    const viewport = optsRef.current.viewportRef.current;
    if (!viewport) return;
    let detach: (() => void) | undefined;
    let gone = false;
    const attach = () => {
      const mod = touchPart.get();
      if (mod && !gone && !detach) detach = mod.attachTouchInput<T>(viewport, () => optsRef.current, setTouch);
    };
    if (touchPart.get()) attach();
    const load = () => {
      if (!detach) touchPart.load().then(attach, () => undefined);
    };
    // A device with a touch screen gets it at once, or its first gesture would be missed
    if (!detach && typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches) load();
    // Swipe actions and pull to refresh are touch only, so a grid that asks for one loads the part now
    if (!detach && (optsRef.current.swipeActions || optsRef.current.onRefresh)) load();
    const idle = typeof requestIdleCallback === 'function';
    const handle = detach ? 0 : idle ? requestIdleCallback(load, { timeout: 2000 }) : window.setTimeout(load, 300);
    viewport.addEventListener('pointerdown', load, { once: true, passive: true });
    return () => {
      gone = true;
      if (idle) cancelIdleCallback(handle);
      else clearTimeout(handle);
      viewport.removeEventListener('pointerdown', load);
      detach?.();
    };
  }, []);

  return { touch };
}
