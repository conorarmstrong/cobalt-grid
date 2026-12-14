import type { GridEngine, RowPipelineHook } from './grid-engine.js';
import type { GridState } from './types.js';

// ==================== PLUGIN ARCHITECTURE ====================

export interface CobaltGridPlugin<T = Record<string, unknown>> {
  readonly name: string;
  readonly version?: string;
  pipelineHook?: RowPipelineHook<T>;
  onInit?: (engine: GridEngine<T>) => void;
  onStateChange?: (state: GridState<T>, engine: GridEngine<T>) => void;
  onDestroy?: () => void;
}

export class PluginManager<T = Record<string, unknown>> {
  #plugins = new Map<
    string,
    { plugin: CobaltGridPlugin<T>; unsubState?: () => void; unsubHook?: () => void }
  >();

  #engine: GridEngine<T>;

  constructor(engine: GridEngine<T>) {
    this.#engine = engine;
  }

  public register(plugin: CobaltGridPlugin<T>): void {
    if (this.#plugins.has(plugin.name)) {
      this.unregister(plugin.name);
    }
    const unsubHook = plugin.pipelineHook
      ? this.#engine.registerPipelineHook(plugin.pipelineHook)
      : undefined;
    const unsubState = plugin.onStateChange
      ? this.#engine.subscribe((s) => plugin.onStateChange!(s, this.#engine))
      : undefined;

    this.#plugins.set(plugin.name, { plugin, unsubHook, unsubState });
    try {
      plugin.onInit?.(this.#engine);
    } catch (err) {
      // A plugin that fails to initialise must not stay half-registered.
      this.unregister(plugin.name);
      throw err;
    }
  }

  public unregister(name: string): boolean {
    const entry = this.#plugins.get(name);
    if (!entry) return false;
    this.#plugins.delete(name);
    entry.unsubHook?.();
    entry.unsubState?.();
    entry.plugin.onDestroy?.();
    return true;
  }

  public list(): string[] {
    return Array.from(this.#plugins.keys());
  }

  public destroyAll(): void {
    let firstError: unknown;
    for (const name of Array.from(this.#plugins.keys())) {
      try {
        this.unregister(name);
      } catch (err) {
        firstError ??= err;
      }
    }
    if (firstError !== undefined) throw firstError;
  }
}
