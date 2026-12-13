import React, { useEffect, useSyncExternalStore } from 'react';
import { extrasPart } from '../lazyParts.js';
import type { ExtrasProps } from './extras.js';

const idle = () => 'idle' as const;

/**
 * The title bar, pop-ups, the menu on empty space and the one-direction wheel. Their code is a lazy part, so a
 * grid that uses none of them never loads it. An empty bar holds the title bar's place until it has loaded.
 */
export function ExtrasSlot<T>(props: ExtrasProps<T>) {
  useSyncExternalStore(extrasPart.subscribe, extrasPart.status, idle);
  const part = extrasPart.get();
  useEffect(() => {
    if (!part) extrasPart.request();
  }, [part]);
  if (!part) return props.titleBar ? <div className="cg-titlebar" aria-hidden="true" /> : null;
  return <part.GridExtras<T> {...props} />;
}
