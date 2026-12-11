'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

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
}

/**
 * Full screen for the grid's root element. It uses the browser's full screen mode. Where that is missing or
 * refused, as on iPhone, the grid fills the window instead and Escape leaves it.
 */
export function useFullScreen(
  rootRef: React.RefObject<HTMLElement | null>,
  enabled: boolean,
  onChange?: (on: boolean) => void
): FullScreenControl {
  const [native, setNative] = useState(false);
  const [fallback, setFallback] = useState(false);
  const on = enabled && (native || fallback);

  useEffect(() => {
    if (!enabled) return;
    const el = rootRef.current;
    const sync = () => setNative(document.fullscreenElement !== null && document.fullscreenElement === el);
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      if (document.fullscreenElement && document.fullscreenElement === el) void document.exitFullscreen().catch(() => undefined);
    };
  }, [enabled, rootRef]);

  const handler = useRef(onChange);
  handler.current = onChange;
  const seen = useRef(false);
  useEffect(() => {
    if (seen.current !== on) {
      if (on || seen.current) handler.current?.(on);
      seen.current = on;
    }
  }, [on]);

  const set = useCallback(
    (next: boolean) => {
      const el = rootRef.current;
      if (!el || typeof document === 'undefined') return;
      if (next) {
        if (typeof el.requestFullscreen === 'function' && document.fullscreenEnabled) {
          el.requestFullscreen().catch(() => setFallback(true));
        } else setFallback(true);
      } else {
        setFallback(false);
        if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => undefined);
      }
    },
    [rootRef]
  );

  useEffect(() => {
    if (!fallback) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setFallback(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fallback]);

  const onRef = useRef(on);
  onRef.current = on;
  const toggle = useCallback(() => set(!onRef.current), [set]);

  return { enabled, on, toggle, set, className: enabled && fallback ? ' cg-fullscreen' : '' };
}
