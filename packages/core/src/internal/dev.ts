// Set by bundlers and Node. Not there in a plain browser page, where nothing is logged.
declare const process: { env: { NODE_ENV?: string } };
// This repo's own bundles set `__COBALT_DEV__` through `define`, so esbuild drops the development code at build time.
// Anywhere else it is not declared and `isDevelopment()` decides.
declare const __COBALT_DEV__: boolean | undefined;

/** True only when `NODE_ENV` is `development`. A production build never gets past this. */
export function isDevelopment(): boolean {
  try {
    // Written out in full so a bundler can put the value in. Without a bundler or Node, `process` is missing and this throws.
    return process.env.NODE_ENV === 'development';
  } catch {
    return false;
  }
}

const warned = new Set<string>();

/** Logs a warning in development, once for each `id`. It never throws. */
export function warnOnce(id: string, message: string): void {
  try {
    if ((typeof __COBALT_DEV__ !== 'undefined' ? !__COBALT_DEV__ : !isDevelopment()) || warned.has(id)) return;
    warned.add(id);
    console.warn(`[cobalt-grid] ${message}`);
  } catch {
    // A warning must never break the grid
  }
}
