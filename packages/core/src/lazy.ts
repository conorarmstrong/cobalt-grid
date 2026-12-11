// Parts of the library that are downloaded the first time they are needed. A bundler turns each
// `import()` into a separate file.

export type LazyStatus = 'idle' | 'loading' | 'ready' | 'failed';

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
export const formulasPart = createLazyPart('formulas', () => import('./formula-engine.js'));

/** The Excel and PDF writers. */
export const exportPart = createLazyPart('export', () => import('./export-part.js'));

/** Grouping, tree data, pivot, master-detail and server-side rows. */
export const enterprisePart = createLazyPart('enterprise', () => import('./enterprise-part.js'));

/** The CSV, JSON and Markdown writers. */
export const textPart = createLazyPart('text', () => import('./text-part.js'));

export type CorePart = 'formulas' | 'export' | 'enterprise' | 'text';

/**
 * Loads parts of the library before they are needed, so nothing waits for them later. With no
 * names it loads them all. The promise rejects when a part cannot be loaded.
 */
export async function preload(...parts: CorePart[]): Promise<void> {
  const all = { formulas: formulasPart, export: exportPart, enterprise: enterprisePart, text: textPart };
  const names = parts.length > 0 ? parts : (Object.keys(all) as CorePart[]);
  await Promise.all(names.map((name) => all[name].preload()));
}
