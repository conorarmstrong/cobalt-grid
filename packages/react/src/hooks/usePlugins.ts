import { useEffect, useRef } from 'react';
import { PluginManager, type CobaltGridPlugin, type GridEngine } from '@cobalt-grid/core';

function samePlugins(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((p, i) => p === b[i]);
}

/**
 * Registers the plugins on the engine and removes them when the list changes or the grid goes.
 * A new array holding the same plugins is not a change. A plugin whose `onInit` throws is left out
 * and the error is logged, so the grid still draws.
 */
export function usePlugins<T>(engine: GridEngine<T>, plugins: ReadonlyArray<CobaltGridPlugin<T>> | undefined): void {
  const steady = useRef(plugins);
  if (!samePlugins(steady.current, plugins)) steady.current = plugins;
  const list = steady.current;
  useEffect(() => {
    if (!list || list.length === 0) return;
    const manager = new PluginManager<T>(engine);
    for (const plugin of list) {
      try {
        manager.register(plugin);
      } catch (error) {
        console.error(`[cobalt-grid] The plugin "${plugin.name}" failed to start and was left out.`, error);
      }
    }
    return () => {
      try {
        manager.destroyAll();
      } catch (error) {
        console.error('[cobalt-grid] A plugin failed while stopping.', error);
      }
    };
  }, [engine, list]);
}
