import type { BodySlotHost } from '../contracts/slots.js';
import type { GridEngine } from '@cobalt-grid/core';
import type { FeatureContext, FeatureHooks, FeatureRef, RenderFeature } from '../contracts/feature.js';
import type { GestureRef, GestureSpec } from '../contracts/gesture.js';
import { Dirty, type GridView, type ViewOptions } from '../contracts/view.js';
import type { ColumnLayout } from '../layout.js';
import { late } from '../late.js';

/** What the view remembers between calls: the features and gestures that are being loaded */
export interface FeatureState {
  loading: Set<string>;
  gestureLoading: Set<string>;
}

/** What installing a feature needs of the view */
export interface FeatureEnv<T> {
  engine: GridEngine<T>;
  view: () => GridView<T>;
  opts: () => ViewOptions<T>;
  features: ReadonlyArray<RenderFeature<T> | FeatureRef<T>>;
  gestures: ReadonlyArray<GestureSpec<T> | GestureRef<T>>;
  installed: Map<string, FeatureHooks<T>>;
  gestureSpecs: GestureSpec<T>[];
  adoptCss(part: string): void;
  destroyed(): boolean;
  rebuildHooks(): void;
  layout(): ColumnLayout<T>;
  slots(): BodySlotHost<T> | undefined;
}

/**
 * Installs the features the options need and adds the gestures, loading the ones that are references. A grid with neither never loads
 * this, which is why it is a part.
 */
function settle<T>(e: FeatureEnv<T>, st: FeatureState): void {
  const { engine, installed } = e;
  const context = (): FeatureContext<T> => {
    const view = e.view();
    return {
      engine,
      view,
      options: e.opts,
      invalidate: (mask, rows) => view.invalidate(mask, rows),
      anchor: { capture: () => ({ rowId: 0, offset: 0 }), restore: () => undefined },
      keepAlive: (id, why) => view.keepAlive(id, why),
      layout: e.layout,
      wantsRow: (kind) => e.slots()?.wantsRow(kind) ?? false,
      t: e.opts().t,
    };
  };
  const install = (f: RenderFeature<T>): FeatureHooks<T> => {
    for (const part of f.cssParts) e.adoptCss(part);
    return f.install(context());
  };
  let changed = false;
  // A feature that is no longer asked for is let go
  for (const [id, h] of installed) {
    if (e.features.some((f) => f.id === id)) continue;
    h.dispose?.();
    installed.delete(id);
    st.loading.delete(id);
    changed = true;
  }
  for (const f of e.features) {
    if (installed.has(f.id)) continue;
    if (!f.needed(e.opts(), engine.getState())) continue;
    if ('install' in f) {
      installed.set(f.id, install(f as RenderFeature<T>));
      changed = true;
    } else if (!st.loading.has(f.id)) {
      st.loading.add(f.id);
      const ref = f as FeatureRef<T>;
      void ref.load().then(
        (mod) => {
          if (e.destroyed() || installed.has(ref.id)) return;
          installed.set(ref.id, install(mod));
          e.rebuildHooks();
          e.view().invalidate(Dirty.FEATURES);
        },
        (err: unknown) => {
          // Not kept as loading, so the next frame asks again
          st.loading.delete(ref.id);
          console.error(`Cobalt Grid: the feature "${ref.id}" could not be loaded`, err);
        }
      );
    }
  }
  if (changed) e.rebuildHooks();

  const addGesture = (g: GestureSpec<T>) => {
    if (e.gestureSpecs.some((x) => x.id === g.id)) return;
    for (const part of g.cssParts) e.adoptCss(part);
    e.gestureSpecs.push(g);
    e.gestureSpecs.sort((a, b) => b.priority - a.priority);
  };
  for (const g of e.gestures) {
    if ('start' in g) {
      addGesture(g);
      continue;
    }
    if (st.gestureLoading.has(g.id) || e.gestureSpecs.some((x) => x.id === g.id) || !g.needed(e.opts(), engine.getState())) continue;
    st.gestureLoading.add(g.id);
    void g.load().then(
      (spec) => {
        if (!e.destroyed()) addGesture(spec);
      },
      (err: unknown) => {
        st.gestureLoading.delete(g.id);
        console.error(`Cobalt Grid: the gesture "${g.id}" could not be loaded`, err);
      }
    );
  }
}

/** The rows above `top` whose cells span rows into it, so a merged cell is drawn while any of its rows is in view */
function spanOrigins<T>(hooks: ReadonlyArray<FeatureHooks<T>>, top: number, columns: number): number[] {
  const at = (ri: number, ci: number) => {
    for (const h of hooks) {
      const span = h.span?.(ri, ci);
      if (span) return span;
    }
    return undefined;
  };
  const out = new Set<number>();
  for (let ci = 0; ci < columns; ci++) {
    let r = top;
    while (r > 0 && at(r, ci)?.covered) r--;
    if (r < top && (at(r, ci)?.rowSpan ?? 1) > top - r) out.add(r);
  }
  return [...out];
}

/** Installing features and gestures */
export const features = { settle, spanOrigins };
export type FeaturesPath = typeof features;

late.features = features;
