import { useCallback, useEffect, useRef } from 'react';
import type { ClipboardKeyHandlers, ClipboardKeyKind, ClipboardKeys } from '@cobalt-grid/core/internal';
import { inputPart } from '../lazyParts.js';

export type { ClipboardKeyHandlers };

/**
 * The Firefox clipboard fallback of core's `ClipboardKeys`, with the handlers kept current across renders. The class loads with the input
 * part. A chord pressed before then waits for it, and the clipboard event the browser sends for it, if any, takes the chord back.
 */
export function useClipboardKeys(handlers: ClipboardKeyHandlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const keys = useRef<ClipboardKeys | null>(null);
  const waiting = useRef(new Set<ClipboardKeyKind>());
  const made = (): ClipboardKeys | null => {
    const part = inputPart.get();
    if (!part) return null;
    keys.current ??= new part.ClipboardKeys(() => ref.current);
    return keys.current;
  };
  const disarm = useCallback((...kinds: ClipboardKeyKind[]) => {
    for (const k of kinds) waiting.current.delete(k);
    keys.current?.disarm(...kinds);
  }, []);
  useEffect(() => () => disarm('c', 'x', 'v'), [disarm]);
  const arm = useCallback((kind: ClipboardKeyKind) => {
    const k = made();
    if (k) return k.arm(kind);
    waiting.current.add(kind);
    inputPart.load().then(
      () => {
        if (waiting.current.delete(kind)) made()?.arm(kind);
      },
      () => waiting.current.delete(kind)
    );
  }, []);
  return { arm, disarm };
}
