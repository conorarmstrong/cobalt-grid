import type { ServerBlockCache, ServerBlockResponse } from './types.js';

export interface ServerCacheOptions {
  /** Milliseconds a response is kept. Default: until evicted. */
  ttl?: number;
  /** Most responses kept, the least recently used going first. Default 200. */
  maxEntries?: number;
}

/** A cache of block responses in memory, for `ServerDataSource.cache`. Share one between data sources only for the same data. */
export function createServerCache<T = Record<string, unknown>>(options: ServerCacheOptions = {}): ServerBlockCache<T> {
  const ttl = options.ttl !== undefined && options.ttl >= 0 ? options.ttl : Infinity;
  const max = options.maxEntries !== undefined && options.maxEntries >= 1 ? Math.floor(options.maxEntries) : 200;
  const entries = new Map<string, { at: number; response: ServerBlockResponse<T> }>();
  return {
    get(key) {
      const hit = entries.get(key);
      if (!hit) return undefined;
      entries.delete(key);
      if (Date.now() - hit.at > ttl) return undefined;
      entries.set(key, hit);
      return hit.response;
    },
    set(key, response) {
      entries.delete(key);
      entries.set(key, { at: Date.now(), response });
      while (entries.size > max) entries.delete(entries.keys().next().value as string);
    },
    clear() {
      entries.clear();
    },
  };
}
