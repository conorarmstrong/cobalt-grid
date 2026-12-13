// Test kit for the renderer's streams: features, editors and gestures. Not exported from the package and left out of `dist`.
// It registers every part of the view, as an adapter that draws synchronously does, so a test sees the whole view.
import '../late-all.js';
import { GridEngine, type ColumnDef, type GridOptions, type GridRow, type RowId } from '@cobalt-grid/core';
import type { FeatureContext, FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { RowModel } from '../contracts/model.js';
import type { BodySlotHost, SlotRow } from '../contracts/slots.js';
import type { ViewEnv, ViewOptions } from '../contracts/view.js';
import { computeColumnLayout, computeRowScale } from '../layout.js';
import { createModelEnv, type ModelEnv } from '../model/cell-model.js';
import { buildRowModels } from '../model/row-model.js';
import { writeRow } from '../patch/row-write.js';
import { serializeRow } from '../serialize-cells.js';
import { fakeView, type FakeView } from './fake-view.js';

export { normalise } from './normalise.js';
export { writeCell } from '../patch/cell-patch.js';
export { fakeView, type FakeLayout, type FakeView } from './fake-view.js';

/** A real engine over the rows and columns, with the options a test wants */
export function fakeEngine<T extends Record<string, unknown>>(rows: T[], columns: ColumnDef<T>[], opts: Partial<GridOptions<T>> = {}): GridEngine<T> {
  return new GridEngine<T>({ columns, rows, ...opts } as GridOptions<T>);
}

/** Manual frames and sizes: nothing runs until the test says so */
export function testEnv(): ViewEnv & { tick(): void; resize(w: number, h: number): void; advance(ms: number): void } {
  let next = 1;
  let clock = 0;
  const frames = new Map<number, () => void>();
  const watchers = new Set<(w: number, h: number) => void>();
  return {
    raf: (cb) => {
      frames.set(next, cb);
      return next++;
    },
    caf: (id) => void frames.delete(id),
    observeSize: (_el, cb) => {
      watchers.add(cb);
      return () => void watchers.delete(cb);
    },
    now: () => clock,
    tick() {
      const run = [...frames.values()];
      frames.clear();
      for (const f of run) f();
    },
    resize: (w, h) => watchers.forEach((cb) => cb(w, h)),
    advance: (ms) => void (clock += ms),
  };
}

export function defaultViewOptions<T>(over: Partial<ViewOptions<T>> = {}): ViewOptions<T> {
  return {
    gridId: 'g',
    rowHeight: 36,
    rowOverscan: 4,
    columnOverscan: 2,
    defaultColumnWidth: 150,
    zoom: 1,
    dir: 'ltr',
    hideHeader: false,
    testIds: false,
    t: (key) => key,
    rowDrag: false,
    rowDragRight: false,
    rowSelect: false,
    rowSelectRight: false,
    readOnly: false,
    ...over,
  };
}

/** What a feature's `install` is given, with a fake view and the hooks of nothing else */
function featureContext<T>(engine: GridEngine<T>, options: ViewOptions<T>, view: FakeView<T>): FeatureContext<T> {
  const layoutOf = () => computeColumnLayout(engine.getState(), options.defaultColumnWidth, options.rowDrag, options.rowSelect);
  return {
    engine,
    view,
    options: () => options,
    invalidate: () => undefined,
    anchor: { capture: () => ({ rowId: 0, offset: 0 }), restore: () => undefined },
    keepAlive: view.keepAlive,
    layout: layoutOf,
    wantsRow: () => false,
    t: options.t,
  };
}

/** The env the model builders read, for the engine as it is now and the features installed */
export function modelEnv<T>(engine: GridEngine<T>, features: ReadonlyArray<RenderFeature<T>> = [], over: Partial<ViewOptions<T>> = {}): ModelEnv<T> {
  const options = defaultViewOptions<T>(over);
  const state = engine.getState();
  const view = fakeView<T>(engine, { rowHeight: options.rowHeight, widths: state.visibleColumns.map(() => options.defaultColumnWidth), width: 960, height: 420 });
  const hooks: FeatureHooks<T>[] = features.map((f) => f.install(featureContext(engine, options, view)));
  const viewport = view.viewport();
  // Row numbers and other utility widths come from the layout hooks, so they are asked first
  let rowNumberWidth = 0;
  for (const h of hooks) rowNumberWidth = h.layout?.({ state, options, viewport }).rowNumberWidth ?? rowNumberWidth;
  const layout = computeColumnLayout(state, options.defaultColumnWidth, options.rowDrag, options.rowSelect, rowNumberWidth, options.rowSelect, undefined, undefined, options.pinCaps, options.rowDragRight, options.rowSelectRight);
  const total = state.visibleRows.length * options.rowHeight;
  return createModelEnv({ engine, options, layout, scale: computeRowScale(total, 420, 0, options.zoom), colStart: layout.leftCount, colEnd: layout.centerEnd, hooks });
}

/** Pure model run, no DOM: the rows `range` covers (all of them by default) with the features installed */
export function buildModels<T>(engine: GridEngine<T>, features: RenderFeature<T>[] = [], opts: Partial<ViewOptions<T>> = {}, range?: [number, number]): RowModel[] {
  const env = modelEnv(engine, features, opts);
  return buildRowModels(env, range?.[0] ?? 0, range?.[1] ?? env.state.visibleRows.length - 1);
}

/** The DOM writer's output for a row */
export function writeDom(m: RowModel): HTMLElement {
  return writeRow(document, m);
}

/** The HTML writer's output for a row */
export function writeHtml(m: RowModel): string {
  return serializeRow(m);
}

/** A slot host that records what it is told, as `[method, row id, changed keys]`. By default it wants nothing. */
export function recordingSlots<T>(wants: Partial<{ cell: (col: ColumnDef<T>) => boolean; row: (kind: string) => boolean; editor: (col: ColumnDef<T>) => boolean }> = {}): BodySlotHost<T> & { log: Array<[string, string, ReadonlySet<string>?]> } {
  const log: Array<[string, string, ReadonlySet<string>?]> = [];
  return {
    log,
    wantsCell: (_kind, col) => wants.cell?.(col) ?? false,
    wantsRow: (kind) => wants.row?.(kind) ?? false,
    wantsEditor: (col) => wants.editor?.(col) ?? false,
    attachRow: (row: SlotRow<T>) => void log.push(['attachRow', row.id]),
    updateRow: (row: SlotRow<T>, changed) => void log.push(['updateRow', row.id, changed]),
    detachRow: (row: SlotRow<T>) => void log.push(['detachRow', row.id]),
    flush: () => void log.push(['flush', '']),
  };
}

export type { GridRow, RowId };
