import { useEffect, useLayoutEffect } from 'react';

/** useLayoutEffect in the browser. On a server it would warn under React 18, and it never runs there anyway. */
export const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
