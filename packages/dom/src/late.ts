import type { FeaturesPath } from './late/features.js';
import type { GeometryPath } from './late/geometry.js';
import type { BlocksPath } from './late/blocks.js';
import type { EventsPath } from './late/events.js';
import type { KeepAlivePath } from './late/keep-alive.js';
import type { PinnedPath } from './late/pinned.js';
import type { SlowPath } from './late/slow.js';
import type { ZoomPath } from './late/zoom.js';

/**
 * The parts of the view that only some grids use. Each is its own module, so an adapter that cares about its first load (the element) holds
 * only the view's core, and the part comes in the first time a grid needs it. An adapter that wants everything at once imports
 * `@cobalt-grid/dom/late-all` once, which registers every part before the first paint, as an adapter that draws synchronously does.
 *
 * - slow: the model path of a row, for what the quick path leaves out: boxes, utility cells, framework content, hooks, validation and change marks
 * - features: installing the render features and the gestures an adapter passes, which an adapter with none never needs
 * - events: the dispatcher of keys, clicks and the other events, and the native listeners that feed it
 * - pinned: the pinned top and bottom rows
 * - geometry: hit testing by point, the rect of a cell and the scroll calls
 * - keepAlive: the active and edited rows, and rows a feature holds, kept drawn outside the window
 * - blocks: the frozen rows and the sticky group rows and totals, in blocks of their own
 * - zoom: putting the rows back where they were when the zoom changes the scroll mapping
 */
export interface Late {
  slow: SlowPath | null;
  events: EventsPath | null;
  features: FeaturesPath | null;
  pinned: PinnedPath | null;
  geometry: GeometryPath | null;
  keepAlive: KeepAlivePath | null;
  zoom: ZoomPath | null;
  blocks: BlocksPath | null;
}
export type LateName = keyof Late;

export const late: Late = { slow: null, events: null, features: null, pinned: null, geometry: null, keepAlive: null, zoom: null, blocks: null };

const loaders: Record<LateName, () => Promise<unknown>> = {
  slow: () => import('./late/slow.js'),
  events: () => import('./late/events.js'),
  features: () => import('./late/features.js'),
  pinned: () => import('./late/pinned.js'),
  geometry: () => import('./late/geometry.js'),
  keepAlive: () => import('./late/keep-alive.js'),
  zoom: () => import('./late/zoom.js'),
  blocks: () => import('./late/blocks.js'),
};

const pending = new Map<LateName, Promise<boolean>>();

/** Loads a part, once. Resolves false when it could not be loaded, so the view goes on without it. */
export function lateLoad(name: LateName): Promise<boolean> {
  if (late[name]) return Promise.resolve(true);
  let p = pending.get(name);
  if (!p) {
    p = loaders[name]().then(
      () => true,
      (err: unknown) => {
        // A failed load is not kept, so the next ask tries again
        pending.delete(name);
        console.error(`Cobalt Grid: could not load ${name}`, err);
        return false;
      }
    );
    pending.set(name, p);
  }
  return p;
}

/** Asks for the parts a grid is likely to need, once the first frame is on screen */
export function latePreload(...names: LateName[]): void {
  const go = () => {
    for (const n of names) void lateLoad(n);
  };
  const g = globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (g.requestIdleCallback) g.requestIdleCallback(go, { timeout: 1500 });
  else setTimeout(go, 200);
}
