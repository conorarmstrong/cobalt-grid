import type { GridEngine, RestoreReport } from './grid-engine.js';
import { parsePivotDateKey } from './pivot-dates.js';
import type { ColumnKey, PivotChangedEvent, SerializedPivotConfig } from './types.js';

// Saved pivot layouts and the event for a changing pivot. They are functions of an engine, kept in
// their own file, so a grid that does not use them does not carry them.

const copy = <V>(v: V): V => JSON.parse(JSON.stringify(v)) as V;

const isLayout = (v: unknown): v is SerializedPivotConfig => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** The saved layouts, which the engine keeps so `serializeState` has them. A saved value that is not an object is not a layout. */
function layoutsOf<T>(engine: GridEngine<T>): Map<string, SerializedPivotConfig> {
  const saved = engine.getStateExtra('pivotLayouts');
  return new Map(saved && typeof saved === 'object' && !Array.isArray(saved) ? Object.entries(saved).filter(([, v]) => isLayout(v)) : []);
}

function keepLayouts<T>(engine: GridEngine<T>, layouts: Map<string, SerializedPivotConfig>): void {
  engine.setStateExtra('pivotLayouts', layouts.size > 0 ? Object.fromEntries(layouts) : undefined);
}

/** The pivot settings as saved: without `processColumn`, safe to store as JSON. */
export function getPivotLayout<T>(engine: GridEngine<T>): SerializedPivotConfig {
  return engine.serializeState().pivot;
}

/**
 * Applies saved pivot settings, in the way `restoreState` does: what does not fit the columns is
 * left out and reported. A column with `pivotable: false` does not fit. Settings the layout does
 * not name go back to their default, so the result is the layout and not a mix. `enabled` is kept
 * as it is unless the layout names it.
 */
export function setPivotLayout<T>(engine: GridEngine<T>, layout: Partial<SerializedPivotConfig>): RestoreReport {
  const state = engine.getState();
  const blocked = new Set(state.columns.filter((c) => c.pivotable === false).map((c) => c.key));
  const dropped: RestoreReport['dropped'] = [];
  const barred = (k: ColumnKey): boolean => blocked.has(k) || blocked.has(parsePivotDateKey(k)?.colKey ?? '');
  const keep = <V>(path: string, list: V[] | undefined, key: (v: V) => ColumnKey): V[] | undefined => {
    if (!Array.isArray(list)) return list;
    const kept = list.filter((v) => !barred(key(v)));
    if (kept.length !== list.length) dropped.push({ path: `pivot.${path}`, reason: 'a column that cannot be pivoted' });
    return kept;
  };
  const clean: Partial<SerializedPivotConfig> = { ...layout };
  for (const list of ['rowGroupColumns', 'pivotColumns', 'filterColumns'] as const) {
    if (clean[list]) clean[list] = keep(list, clean[list], (k) => k);
  }
  if (clean.valueColumns) clean.valueColumns = keep('valueColumns', clean.valueColumns, (v) => v.colKey);
  if (clean.filters) clean.filters = keep('filters', clean.filters, (f) => f.colKey);
  const full = {
    enabled: state.pivot.enabled,
    rowGroupColumns: [],
    pivotColumns: [],
    valueColumns: [],
    showRowTotals: true,
    showGrandTotal: true,
    ...clean,
  };
  const report = engine.restoreState({ pivot: full as SerializedPivotConfig, version: engine.serializeState().version }, { only: ['pivot'] });
  return { dropped: [...dropped, ...report.dropped] };
}

function tell(listeners: Iterable<() => void>): void {
  let failure: unknown;
  let failed = false;
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch (err) {
      if (!failed) failure = err;
      failed = true;
    }
  }
  // One listener that throws must not stop the others or undo the change
  if (failed) {
    queueMicrotask(() => {
      throw failure;
    });
  }
}

/** The names of the saved layouts, in the order they were first saved. */
export function getPivotLayoutNames<T>(engine: GridEngine<T>): string[] {
  return Array.from(layoutsOf(engine).keys());
}

/** Copies of the saved layouts, by name. Store them, and give them back with `setPivotLayouts`. */
export function getPivotLayouts<T>(engine: GridEngine<T>): Record<string, SerializedPivotConfig> {
  const out = Object.create(null) as Record<string, SerializedPivotConfig>;
  for (const [name, layout] of layoutsOf(engine)) out[name] = copy(layout);
  return { ...out };
}

/** Replaces the saved layouts with these. Something that is not an object of layouts is left out and reported. */
export function setPivotLayouts<T>(engine: GridEngine<T>, layouts: Record<string, SerializedPivotConfig>): RestoreReport {
  const dropped: RestoreReport['dropped'] = [];
  const kept = new Map<string, SerializedPivotConfig>();
  for (const [name, layout] of Object.entries(layouts ?? {})) {
    if (isLayout(layout)) kept.set(name, copy(layout));
    else dropped.push({ path: `pivotLayouts.${name}`, reason: 'not an object' });
  }
  keepLayouts(engine, kept);
  return { dropped };
}

/** Saves the pivot settings under a name, replacing a layout of that name. */
export function savePivotLayout<T>(engine: GridEngine<T>, name: string): void {
  if (typeof name !== 'string' || name === '') throw new Error('savePivotLayout needs a name');
  keepLayouts(engine, layoutsOf(engine).set(name, copy(getPivotLayout(engine))));
}

/** Applies a saved layout. Returns null when there is none of that name. */
export function loadPivotLayout<T>(engine: GridEngine<T>, name: string): RestoreReport | null {
  const layout = layoutsOf(engine).get(name);
  return layout ? setPivotLayout(engine, copy(layout)) : null;
}

/** Forgets a saved layout. Returns whether there was one. */
export function deletePivotLayout<T>(engine: GridEngine<T>, name: string): boolean {
  const layouts = layoutsOf(engine);
  const had = layouts.delete(name);
  if (had) keepLayouts(engine, layouts);
  return had;
}

/**
 * Listens for changes to the pivot settings (after the pivot has been built again) and to the
 * saved layouts. Returns a function that stops listening.
 */
export function onPivotChanged<T>(engine: GridEngine<T>, listener: (event: PivotChangedEvent) => void): () => void {
  let last = engine.getState().pivot;
  let lastLayouts = engine.getStateExtra('pivotLayouts');
  const send = (type: PivotChangedEvent['type']) => () => listener({ type, pivot: getPivotLayout(engine), layouts: getPivotLayoutNames(engine) });
  return engine.subscribe((state) => {
    // A change to the layouts comes with the pivot settings when a saved state is applied, and is told once
    if (state.pivot !== last) tell([send('config')]);
    else if (engine.getStateExtra('pivotLayouts') !== lastLayouts) tell([send('layouts')]);
    last = state.pivot;
    lastLayouts = engine.getStateExtra('pivotLayouts');
  });
}
