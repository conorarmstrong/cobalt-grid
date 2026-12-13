import type { CellRange, ColumnDef, GridEngine, GridState } from '@cobalt-grid/core';
import { isNumericColumn } from '@cobalt-grid/core/internal';
import type { ColumnLayout, RowScale } from '../layout.js';
import type { FeatureHooks } from '../contracts/feature.js';
import type { CellParams } from '../contracts/model.js';
import type { BodySlotHost } from '../contracts/slots.js';
import type { ViewOptions } from '../contracts/view.js';

export interface Rect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/**
 * What the model builders read, prepared once per frame. The builders are pure: the same env and the same row give the same
 * models, so a test needs no DOM and no view.
 */
export interface ModelEnv<T> {
  engine: GridEngine<T>;
  state: GridState<T>;
  options: ViewOptions<T>;
  layout: ColumnLayout<T>;
  scale: RowScale;
  /** Half-open range of centre columns to draw */
  colStart: number;
  colEnd: number;
  /** Feature hooks, in feature order */
  hooks: ReadonlyArray<FeatureHooks<T>>;
  slots?: Pick<BodySlotHost<T>, 'wantsCell' | 'wantsEditor' | 'wantsRow'>;
  /** The element's `renderCell`, which draws a cell as a string or a node */
  renderCell?: (p: CellParams<T>) => string | Node | null;
  /** The aria-rowindex of the first row of the zone being built, header rows included */
  ariaBase: number;
  /** Normalised selection ranges */
  rects: Rect[];
  selectedRowIds: ReadonlySet<string | number>;
  /** Columns that feature `cellContent` hooks claimed, by column key. Rebuilt with the columns. */
  contentBuilders: Map<string, ReturnType<NonNullable<FeatureHooks<T>['cellContent']>> | null>;
}

const rectOf = (r: CellRange): Rect => ({
  r0: Math.min(r.start.rowIndex, r.end.rowIndex),
  r1: Math.max(r.start.rowIndex, r.end.rowIndex),
  c0: Math.min(r.start.colIndex, r.end.colIndex),
  c1: Math.max(r.start.colIndex, r.end.colIndex),
});

export interface ModelEnvInput<T> {
  engine: GridEngine<T>;
  options: ViewOptions<T>;
  layout: ColumnLayout<T>;
  scale: RowScale;
  colStart: number;
  colEnd: number;
  hooks?: ReadonlyArray<FeatureHooks<T>>;
  slots?: ModelEnv<T>['slots'];
  renderCell?: ModelEnv<T>['renderCell'];
  ariaBase?: number;
  /** The content builders of the last env, kept while the columns stay the same */
  contentBuilders?: ModelEnv<T>['contentBuilders'];
}

export function createModelEnv<T>(input: ModelEnvInput<T>): ModelEnv<T> {
  const state = input.engine.getState();
  return {
    engine: input.engine,
    state,
    options: input.options,
    layout: input.layout,
    scale: input.scale,
    colStart: input.colStart,
    colEnd: input.colEnd,
    hooks: input.hooks ?? [],
    slots: input.slots,
    renderCell: input.renderCell,
    ariaBase: input.ariaBase ?? input.layout.bandRows + 2,
    rects: state.selectionRanges.map(rectOf),
    selectedRowIds: state.selectedRowIds,
    contentBuilders: input.contentBuilders ?? new Map(),
  };
}

export function alignOf<T>(col: ColumnDef<T>): 'left' | 'right' | 'center' {
  return col.align ?? (isNumericColumn(col) || col.dataType === 'bigint' ? 'right' : col.dataType === 'boolean' ? 'center' : 'left');
}
