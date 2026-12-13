import { useEffect, useSyncExternalStore } from 'react';
import type { LazyStatus } from '@cobalt-grid/core';
import { aiPart } from '../lazyParts.js';

const idle = (): LazyStatus => 'idle';

/** The voice and plain-language code, once it has loaded. It loads when `wanted` is true. */
export function useAiPart(wanted: boolean) {
  useSyncExternalStore(aiPart.subscribe, aiPart.status, idle);
  useEffect(() => {
    if (wanted) aiPart.request();
  }, [wanted]);
  return wanted ? aiPart.get() : undefined;
}
