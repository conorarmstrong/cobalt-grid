// Opt-in reactive row data. With `trackDataMutations` the engine hands out each row's `data` as a
// Proxy. A write through it, at any depth, tells the engine, which refreshes the row.

const proxies = new WeakSet<object>();
/** The object each proxy wraps */
const targets = new WeakMap<object, object>();

/** The plain data under a tracked row's data, which can be copied to a worker. Other values come back as they are. */
export function untrackData<D>(data: D): D {
  return ((typeof data === 'object' && data !== null ? targets.get(data) : undefined) ?? data) as D;
}

const trackable = (value: unknown): value is object =>
  value !== null && typeof value === 'object' && (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype);

/**
 * Wraps one row's data. `touched` is called with the row's own proxy after every write, so the
 * engine can find the row. Nested plain objects and arrays are wrapped when they are read.
 */
export function trackData<D>(data: D, touched: (root: object) => void): D {
  if (!trackable(data) || proxies.has(data)) return data;
  const cache = new WeakMap<object, object>();
  const wrap = (value: object): object => {
    let proxy = cache.get(value);
    if (!proxy) {
      proxy = new Proxy(value, {
        get(target, key) {
          const out = (target as Record<PropertyKey, unknown>)[key];
          return trackable(out) && !proxies.has(out) ? wrap(out) : out;
        },
        set(target, key, next) {
          (target as Record<PropertyKey, unknown>)[key] = next;
          touched(root);
          return true;
        },
        deleteProperty(target, key) {
          delete (target as Record<PropertyKey, unknown>)[key];
          touched(root);
          return true;
        },
      });
      proxies.add(proxy);
      targets.set(proxy, value);
      cache.set(value, proxy);
    }
    return proxy;
  };
  const root = wrap(data);
  return root as D;
}
