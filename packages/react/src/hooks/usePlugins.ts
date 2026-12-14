import { useEffect, useRef } from 'react';
import type { CobaltGridPlugin, GridEngine, PluginManager } from '@cobalt-grid/core';
import { pluginsPart } from '@cobalt-grid/core/internal';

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
export function usePlugins<T>(engine: GridEngine<T>, plugins: readonly CobaltGridPlugin<T>[] | undefined): void {
  const steady = useRef(plugins);
  if (!samePlugins(steady.current, plugins)) steady.current = plugins;
  const list = steady.current;
  useEffect(() => {
    if (!list || list.length === 0) return;
    // The manager is code that loads when a grid has plugins. Plugins start in an effect, so a moment later is no change.
    let manager: PluginManager<T> | undefined;
    let stopped = false;
    const start = (mod: NonNullable<ReturnType<typeof pluginsPart.get>>): void => {
      if (stopped) return;
      manager = new mod.PluginManager<T>(engine);
      for (const plugin of list) {
        try {
          manager.register(plugin);
        } catch (error) {
          console.error(`[cobalt-grid] The plugin "${plugin.name}" failed to start and was left out.`, error);
        }
      }
    };
    const ready = pluginsPart.get();
    if (ready) start(ready);
    else pluginsPart.load().then(start, (error) => console.error('[cobalt-grid] The plugin manager could not be loaded, so the plugins did not start.', error));
    return () => {
      stopped = true;
      try {
        manager?.destroyAll();
      } catch (error) {
        console.error('[cobalt-grid] A plugin failed while stopping.', error);
      }
    };
  }, [engine, list]);
}
