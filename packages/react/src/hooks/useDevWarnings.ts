import { useEffect, useRef } from 'react';
import { isDevelopment, warnOnce } from '@cobalt-grid/core/internal';


// This repo's own bundles set `__COBALT_DEV__` through `define`, so esbuild drops the development code at build time.
// Anywhere else it is not declared and `isDevelopment()` decides.
declare const __COBALT_DEV__: boolean | undefined;

type Watched = { columns?: unknown; serverSide?: unknown };

const WINDOW_MS = 2000;
const LIMIT = 10;

function useChurn(options: Watched): void {
  const seen = useRef({
    columns: { last: options.columns as unknown, times: [] as number[] },
    serverSide: { last: options.serverSide as unknown, times: [] as number[] },
  });
  useEffect(() => {
    try {
      const now = Date.now();
      const check = (name: 'columns' | 'serverSide', value: unknown, advice: string) => {
        const entry = seen.current[name];
        if (entry.last === value) return;
        entry.last = value;
        entry.times = entry.times.filter((t) => now - t < WINDOW_MS);
        entry.times.push(now);
        if (entry.times.length >= LIMIT) {
          warnOnce(`churn:${name}`, `The \`${name}\` prop has been a new object ${LIMIT} times in ${WINDOW_MS / 1000} seconds. ${advice}`);
        }
      };
      check('columns', options.columns, 'Each new array resets the grid\'s columns. Define it outside the component, or wrap it in `useMemo`.');
      check('serverSide', options.serverSide, 'Each new data source drops the blocks fetched and loads again. Create it once, for example with `useMemo`.');
    } catch {
      // A warning must never break the grid
    }
  });
}

function noop(): void {}

/**
 * Warns in development about props that change on every render. In any other build this is an empty
 * function, chosen once when the module loads, so it costs nothing.
 */
export const useDevWarnings: (options: Watched) => void = (typeof __COBALT_DEV__ !== 'undefined' ? __COBALT_DEV__ : isDevelopment()) ? useChurn : noop;
