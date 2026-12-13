import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { TouchInputOptions } from '@cobalt-grid/dom/touch';
import { touchPart } from '../lazyParts.js';
import type { HeaderContext } from './Header.js';

/** What React gives the shared touch gestures. Its header context takes a React mouse event, which the gestures send in the same shape. */
export type ReactTouchOptions<T> = Omit<TouchInputOptions<T>, 'headerCtx'> & { headerCtx: HeaderContext<T> };

/**
 * Touch and pen input, and edge scrolling. It downloads once the page is quiet, or at once when the first
 * finger lands, so the grid itself can appear sooner.
 */
export function useTouchInput<T>(opts: ReactTouchOptions<T>, live?: unknown): { touch: boolean } {
  const [touch, setTouch] = useState(false);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const shared = useRef<{ from: ReactTouchOptions<T>; to: TouchInputOptions<T> } | null>(null);
  const forTouch = (): TouchInputOptions<T> => {
    const from = optsRef.current;
    if (shared.current?.from !== from) {
      const headerCtx = {
        startResize: (e: MouseEvent, ci: number) => optsRef.current.headerCtx.startResize(e as unknown as ReactMouseEvent, ci),
        autoSize: (key: string) => optsRef.current.headerCtx.autoSize(key),
      };
      shared.current = { from, to: { ...from, headerCtx } };
    }
    return shared.current.to;
  };

  useEffect(() => {
    const viewport = optsRef.current.viewportRef.current;
    if (!viewport) return;
    let detach: (() => void) | undefined;
    let gone = false;
    const attach = () => {
      const mod = touchPart.get();
      if (mod && !gone && !detach) detach = mod.attachTouchInput<T>(viewport, forTouch, setTouch);
    };
    if (touchPart.get()) attach();
    const load = () => {
      if (!detach) touchPart.load().then(attach, () => undefined);
    };
    // A device with a touch screen gets it at once, or its first gesture would be missed
    if (!detach && typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches) load();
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
  }, [live]);

  return { touch };
}
