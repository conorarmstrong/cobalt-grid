import type { ColumnDef, SortDirection } from './types.js';

/** The least `resolveColumn` needs of a column. */
type Typed = { key: string; type?: string | string[] };

/** Settings a column can start from: every setting of a column except its key. */
export type ColumnDefaults<C extends Typed = ColumnDef> = Partial<Omit<C, 'key'>>;

/** Settings the grid merges under a column, by name. See `resolveColumns`. */
export type ColumnTypes<C extends Typed = ColumnDef> = Record<string, ColumnDefaults<C>>;

const typeNames = (type: string | string[] | undefined): string[] =>
  type === undefined ? [] : Array.isArray(type) ? type : [type];

/**
 * Merges `defaultColumn`, then the settings of each of the column's `type` names, in order, under
 * the column's own settings. A setting the column leaves out, or sets to `undefined`, comes from
 * the layer below. Settings are replaced as a whole, not merged inside. A column that gets nothing
 * from either is returned as it is, so its identity holds. A type name nobody defined is ignored.
 */
export function resolveColumn<C extends Typed>(
  column: C,
  defaultColumn?: ColumnDefaults<C>,
  columnTypes?: ColumnTypes<C>
): C {
  const layers: ColumnDefaults<C>[] = [];
  if (defaultColumn) layers.push(defaultColumn);
  if (columnTypes) {
    for (const name of typeNames(column.type)) {
      const layer = Object.prototype.hasOwnProperty.call(columnTypes, name) ? columnTypes[name] : undefined;
      if (layer) layers.push(layer);
    }
  }
  if (layers.length === 0) return column;
  const merged: Record<string, unknown> = {};
  for (const layer of layers) {
    for (const [k, v] of Object.entries(layer)) if (v !== undefined && k !== 'key') merged[k] = v;
  }
  let changed = false;
  for (const [k, v] of Object.entries(column)) {
    if (v !== undefined) merged[k] = v;
  }
  for (const k of Object.keys(merged)) {
    if ((column as Record<string, unknown>)[k] !== merged[k]) {
      changed = true;
      break;
    }
  }
  return changed ? (merged as unknown as C) : column;
}

/** `resolveColumn` for a list. Gives the same array back when no column changed. */
export function resolveColumns<C extends Typed>(
  columns: C[],
  defaultColumn?: ColumnDefaults<C>,
  columnTypes?: ColumnTypes<C>
): C[] {
  if (!defaultColumn && !columnTypes) return columns;
  const out = columns.map((c) => resolveColumn(c, defaultColumn, columnTypes));
  return out.every((c, i) => c === columns[i]) ? columns : out;
}

/** What a header click does when no `sortCycle` is set. */
export const DEFAULT_SORT_CYCLE: ReadonlyArray<SortDirection | null> = ['asc', 'desc', null];

/**
 * The sort cycle for a column: its own, else the grid's, else the default. Entries that are not
 * `'asc'`, `'desc'` or `null` are dropped, as are repeats. An empty result falls back to the default.
 */
export function resolveSortCycle(
  column: { sortCycle?: ReadonlyArray<SortDirection | null> } | undefined,
  gridCycle?: ReadonlyArray<SortDirection | null>
): ReadonlyArray<SortDirection | null> {
  for (const source of [column?.sortCycle, gridCycle]) {
    if (!Array.isArray(source)) continue;
    const clean: Array<SortDirection | null> = [];
    for (const step of source) {
      if ((step === 'asc' || step === 'desc' || step === null) && !clean.includes(step)) clean.push(step);
    }
    if (clean.length > 0) return clean;
  }
  return DEFAULT_SORT_CYCLE;
}

/**
 * The step after `current` in a cycle, where `null` is unsorted. A current step the cycle does not
 * hold goes to the first step.
 */
export function nextInSortCycle(
  cycle: ReadonlyArray<SortDirection | null>,
  current: SortDirection | null
): SortDirection | null {
  const at = cycle.indexOf(current);
  if (at === -1) return cycle[0];
  return cycle[(at + 1) % cycle.length];
}
