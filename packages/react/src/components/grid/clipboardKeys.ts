import { useCallback, useEffect, useRef } from 'react';
import { ClipboardKeys, type ClipboardKeyHandlers } from '@cobalt-grid/core/internal';

export type { ClipboardKeyHandlers };

/** The Firefox clipboard fallback of core's `ClipboardKeys`, with the handlers kept current across renders. */
export function useClipboardKeys(handlers: ClipboardKeyHandlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const keys = useRef<ClipboardKeys | null>(null);
  keys.current ??= new ClipboardKeys(() => ref.current);
  const disarm = useCallback((...kinds: Parameters<ClipboardKeys['disarm']>) => keys.current?.disarm(...kinds), []);
  useEffect(() => () => disarm('c', 'x', 'v'), [disarm]);
  const arm = useCallback((kind: Parameters<ClipboardKeys['arm']>[0]) => keys.current?.arm(kind), []);
  return { arm, disarm };
}
