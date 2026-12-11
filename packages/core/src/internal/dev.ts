// Set by bundlers and Node. Not there in a plain browser page, where nothing is logged.
declare const process: { env?: { NODE_ENV?: string } } | undefined;

/** True only when `NODE_ENV` is `development`. A production build never gets past this. */
export function isDevelopment(): boolean {
  try {
    return typeof process !== 'undefined' && process.env?.NODE_ENV === 'development';
  } catch {
    return false;
  }
}

const warned = new Set<string>();

/** Logs a warning in development, once for each `id`. It never throws. */
export function warnOnce(id: string, message: string): void {
  try {
    if (!isDevelopment() || warned.has(id)) return;
    warned.add(id);
    console.warn(`[cobalt-grid] ${message}`);
  } catch {
    // A warning must never break the grid
  }
}
