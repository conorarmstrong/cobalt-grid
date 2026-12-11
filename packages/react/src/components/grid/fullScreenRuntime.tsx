'use client';

import { useEffect, useRef } from 'react';
import type { FullScreenControl } from './fullScreen.js';

/** Follows the browser's full screen mode, handles Escape in the fixed fallback and reports changes. It draws nothing. */
export function FullScreenRuntime({
  rootRef,
  control,
  onChange,
}: {
  rootRef: React.RefObject<HTMLElement | null>;
  control: FullScreenControl;
  onChange?: (on: boolean) => void;
}) {
  const { setNative, setFallback, fallback, on } = control;

  useEffect(() => {
    const el = rootRef.current;
    const sync = () => setNative(document.fullscreenElement !== null && document.fullscreenElement === el);
    document.addEventListener('fullscreenchange', sync);
    // The browser may already be showing this element in full screen
    sync();
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      if (document.fullscreenElement && document.fullscreenElement === el) void document.exitFullscreen().catch(() => undefined);
    };
  }, [rootRef, setNative]);

  const handler = useRef(onChange);
  handler.current = onChange;
  const seen = useRef(false);
  useEffect(() => {
    if (seen.current !== on) {
      handler.current?.(on);
      seen.current = on;
    }
  }, [on]);

  useEffect(() => {
    if (!fallback) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setFallback(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [fallback, setFallback]);

  return null;
}
