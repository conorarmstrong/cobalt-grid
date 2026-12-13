// Opt-in reactive row data. With `trackDataMutations` the engine hands out each row's `data` as a
// Proxy. A write through it, at any depth, tells the engine, which refreshes the row.

const targets = new WeakMap<object, object>();

/** The plain object behind a tracked one, or the value itself */
export function untrackData<V>(value: V): V {
  return (value !== null && typeof value === 'object' ? (targets.get(value as object) ?? value) : value) as V;
}

function trackable(value: unknown): value is object {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return true;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Wraps one row's data. `touched` is called with the row's own proxy after every write, so the
 * engine can find the row. Nested plain objects and arrays are wrapped when they are read.
 */
export function trackData<D>(data: D, touched: (root: object) => void): D {
  if (!trackable(data) || targets.has(data)) return data;
  const cache = new WeakMap<object, object>();
  let root: object;
  const wrap = (value: object): object => {
    let proxy = cache.get(value);
    if (!proxy) {
      proxy = new Proxy(value, {
        get(target, key) {
          const out = Reflect.get(target, key);
          return trackable(out) && !targets.has(out) ? wrap(out) : out;
        },
        set(target, key, next) {
          const ok = Reflect.set(target, key, untrackData(next));
          touched(root);
          return ok;
        },
        deleteProperty(target, key) {
          const ok = Reflect.deleteProperty(target, key);
          touched(root);
          return ok;
        },
        defineProperty(target, key, descriptor) {
          const ok = Reflect.defineProperty(target, key, descriptor);
          touched(root);
          return ok;
        },
      });
      targets.set(proxy, value);
      cache.set(value, proxy);
    }
    return proxy;
  };
  root = wrap(data);
  return root as D;
}
