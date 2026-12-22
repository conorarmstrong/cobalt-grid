// The parts of core that are downloaded the first time they are needed. A bundler turns each
// `import()` into a separate file. Not public: the grids use these, and apps call `preload`.
import type { LazyStatus } from '../lazy.js';

/** A part of the library that loads on demand. Every grid on the page shares it. */
export interface LazyPart<M> {
  /** The part, or undefined when it has not loaded. */
  get(): M | undefined;
  status(): LazyStatus;
  /** True once `preload` has loaded it, which is when a server and a browser may both count on it. */
  preloaded(): boolean;
  /** Loads the part, or joins a load in progress. After a failure it tries again. */
  load(): Promise<M>;
  /** Loads the part unless that has failed already. Safe to call on every render. */
  request(): void;
  /** `load`, and marks the part as preloaded. */
  preload(): Promise<M>;
  subscribe(listener: () => void): () => void;
}

export function createLazyPart<M>(name: string, load: () => Promise<M>): LazyPart<M> {
  let value: M | undefined;
  let status: LazyStatus = 'idle';
  let early = false;
  let inFlight: Promise<M> | null = null;
  const listeners = new Set<() => void>();
  const set = (next: LazyStatus): void => {
    status = next;
    for (const fn of [...listeners]) fn();
  };
  const part: LazyPart<M> = {
    get: () => value,
    status: () => status,
    preloaded: () => early,
    load() {
      if (value !== undefined) return Promise.resolve(value);
      if (inFlight) return inFlight;
      inFlight = load().then(
        (mod) => {
          value = mod;
          inFlight = null;
          set('ready');
          return mod;
        },
        (cause: unknown) => {
          inFlight = null;
          const error = new Error(
            `Cobalt Grid could not load "${name}". If you host cobalt-grid.js yourself, upload its chunks folder beside it.`,
            { cause }
          );
          console.error(error.message, cause);
          set('failed');
          throw error;
        }
      );
      set('loading');
      return inFlight;
    },
    request() {
      // Not at once, because this runs while a grid is drawing and loading tells every grid
      if (status !== 'idle') return;
      queueMicrotask(() => {
        if (status === 'idle') part.load().catch(() => undefined);
      });
    },
    async preload() {
      const mod = await part.load();
      early = true;
      return mod;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return part;
}

/** The formula evaluator. */
export const formulasPart = createLazyPart('formulas', () => import('../formula-engine.js'));

/** The Excel and PDF writers. */
export const exportPart = createLazyPart('export', () => import('../export-part.js'));

/** Grouping, tree data, pivot, master-detail, server-side rows and fuzzy quick search. */
export const enterprisePart = createLazyPart('enterprise', () => import('../enterprise-part.js'));

/** Filtering, quick search and sorting. A grid with none of them never loads it. */
export const pipelinePart = createLazyPart('pipeline', () => import('../pipeline-part.js'));

/** Reading column types from the rows, for a grid that was given no columns. */
export const inferPart = createLazyPart('infer', () => import('../infer-types.js'));

/** The queue that batches `queueTransaction` calls. Not a `CorePart` name. */
export const queuePart = createLazyPart('queue', () => import('../transaction-queue.js'));

/** The plugin manager. Not a `CorePart` name. */
export const pluginsPart = createLazyPart('plugins', () => import('../plugin-manager.js'));

/** The CSV, JSON and Markdown writers. */
export const textPart = createLazyPart('text', () => import('../text-part.js'));

/** Adding, duplicating and removing columns, and reading back the columns users changed. */
export const columnEditsPart = createLazyPart('columnEdits', () => import('../user-columns.js'));

/** Formatting cells by hand, and formats in copy, paste and fill. A grid with no cell formats never loads it. Not a `CorePart` name. */
export const cellFormatsPart = createLazyPart('cellFormats', () => import('../cell-format-part.js'));
