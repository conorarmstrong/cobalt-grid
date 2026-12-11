'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * Where menus and tooltips are drawn. In full screen the browser shows only the full screen element,
 * so they go inside it. Otherwise they go to the body.
 */
export function portalHost(): HTMLElement {
  return (typeof document !== 'undefined' && (document.fullscreenElement as HTMLElement | null)) || document.body;
}

export interface FullScreenControl {
  enabled: boolean;
  on: boolean;
  toggle: () => void;
  set: (on: boolean) => void;
  /** A class for the root element while the fixed fallback is in use */
  className: string;
  /** For the part that watches the browser, `fullScreenRuntime.ts` */
  fallback: boolean;
  setNative: (on: boolean) => void;
  setFallback: (on: boolean) => void;
}

/**
 * Full screen for the grid's root element. It uses the browser's full screen mode. Where that is missing or
 * refused, as on iPhone, the grid fills the window instead and Escape leaves it. The listeners that follow
 * the browser's own changes are in a part that loads with `enableFullScreen`.
 */
export function useFullScreen(rootRef: React.RefObject<HTMLElement | null>, enabled: boolean): FullScreenControl {
  const [native, setNative] = useState(false);
  const [fallback, setFallback] = useState(false);
  const on = enabled && (native || fallback);
  const onRef = useRef(on);
  onRef.current = on;

  const set = useCallback(
    (next: boolean) => {
      const el = rootRef.current;
      if (!enabled || !el) return;
      if (next) {
        if (typeof el.requestFullscreen === 'function' && document.fullscreenEnabled) el.requestFullscreen().catch(() => setFallback(true));
        else setFallback(true);
      } else {
        setFallback(false);
        if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => undefined);
      }
    },
    [rootRef, enabled]
  );
  const toggle = useCallback(() => set(!onRef.current), [set]);

  return { enabled, on, toggle, set, className: enabled && fallback ? ' cg-fullscreen' : '', fallback, setNative, setFallback };
}
