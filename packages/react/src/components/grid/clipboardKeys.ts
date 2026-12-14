import { useCallback, useEffect, useRef } from 'react';
import type { ClipboardKeyHandlers, ClipboardKeyKind, ClipboardKeys } from '@cobalt-grid/core/internal';
import { inputPart } from '../lazyParts.js';

export type { ClipboardKeyHandlers };

/**
 * The Firefox clipboard fallback of core's `ClipboardKeys`, with the handlers kept current across renders. The class loads with the input
 * part. A chord pressed before then waits for it, and the clipboard event the browser sends for it, if any, takes the chord back. A copy
 * or cut takes what the selection held at the keydown, as the keys pressed after it move the selection once the part has loaded.
 */
export function useClipboardKeys(handlers: ClipboardKeyHandlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const keys = useRef<ClipboardKeys | null>(null);
  /** What a chord read at its keydown, for the timer to write */
  const held = useRef(new Map<ClipboardKeyKind, ReturnType<ClipboardKeyHandlers['read']>>());
  const waiting = useRef(new Set<ClipboardKeyKind>());
  const made = (): ClipboardKeys | null => {
    const part = inputPart.get();
    if (!part) return null;
    keys.current ??= new part.ClipboardKeys(() => ({
      ...ref.current,
      read: (kind) => {
        if (!held.current.has(kind)) return ref.current.read(kind);
        const data = held.current.get(kind)!;
        held.current.delete(kind);
        return data;
      },
    }));
    return keys.current;
  };
  const disarm = useCallback((...kinds: ClipboardKeyKind[]) => {
    for (const k of kinds) {
      waiting.current.delete(k);
      held.current.delete(k);
    }
    keys.current?.disarm(...kinds);
  }, []);
  useEffect(() => () => disarm('c', 'x', 'v'), [disarm]);
  const arm = useCallback((kind: ClipboardKeyKind) => {
    const k = made();
    if (k) return k.arm(kind);
    waiting.current.add(kind);
    if (kind !== 'v') held.current.set(kind, ref.current.read(kind));
    inputPart.load().then(
      () => {
        if (waiting.current.delete(kind)) made()?.arm(kind);
      },
      () => {
        if (waiting.current.delete(kind)) {
          held.current.delete(kind);
          ref.current.onFail();
        }
      }
    );
  }, []);
  return { arm, disarm };
}
