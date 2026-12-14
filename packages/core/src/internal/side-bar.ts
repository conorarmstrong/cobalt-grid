import { filterConditions } from '../data-pipeline.js';
import type { GridEngine } from '../grid-engine.js';
import type { AggregationFnName, ColumnDef, ColumnFilter, ColumnKey, GridState } from '../types.js';
import { canGroupColumn } from './column-locks.js';
import { filterToText } from './floating-text.js';

// What the side bar of the React grid and of the element share: the order the columns panel lists, the changes its buttons make, the choice
// of panels and the one line that says what a column's filter does. Neither host's markup is here.

/** The functions a value can use in the columns panel, with the locale key of each name */
export const SIDE_BAR_AGGS: Array<[AggregationFnName, string]> = [
  ['sum', 'sum'],
  ['avg', 'avg'],
  ['min', 'min'],
  ['max', 'max'],
  ['count', 'count'],
  ['first', 'panelAggFirst'],
  ['last', 'panelAggLast'],
  ['distinctCount', 'panelAggDistinctCount'],
];

const NUMERIC = new Set(['number', 'currency', 'percent', 'bigint']);

/** The columns in their shown order. A column the order does not name comes last. */
export function orderedColumns<T>(columns: ColumnDef<T>[], columnOrder: ColumnKey[]): ColumnDef<T>[] {
  const byKey = new Map(columns.map((c) => [c.key, c] as const));
  const out: ColumnDef<T>[] = [];
  for (const key of columnOrder) {
    const col = byKey.get(key);
    if (col) {
      out.push(col);
      byKey.delete(key);
    }
  }
  for (const col of byKey.values()) out.push(col);
  return out;
}

/** The columns whose title has the search text, ignoring case and the space round it. All of them for no text. */
export function searchColumns<T>(columns: ColumnDef<T>[], text: string): ColumnDef<T>[] {
  const needle = text.trim().toLowerCase();
  return needle ? columns.filter((c) => c.title.toLowerCase().includes(needle)) : columns;
}

/** Moves a column one place up or down the list, if the engine allows it. `keys` is the whole order, not a searched part of it. */
export function moveColumnStep<T>(engine: GridEngine<T>, keys: ColumnKey[], key: ColumnKey, step: -1 | 1): void {
  const at = keys.indexOf(key);
  if (at < 0) return;
  const neighbour = keys[at + step];
  const side = step < 0 ? 'before' : 'after';
  if (neighbour && engine.canMoveColumn(key, neighbour, side)) engine.moveColumn(key, neighbour, side);
}

/** The areas of the columns panel: the grouping columns, and in pivot mode the values and the column labels. */
export function columnAreas<T>(engine: GridEngine<T>, state: GridState<T>) {
  const pivotOn = state.pivot.enabled;
  const groupKeys = pivotOn ? state.pivot.rowGroupColumns : state.grouping.columns;
  const labelKeys = state.pivot.pivotColumns;
  const values = state.pivot.valueColumns;
  const setGroupKeys = (next: ColumnKey[]) => (pivotOn ? engine.setPivot({ rowGroupColumns: next }) : engine.setGrouping({ columns: next }));
  return {
    pivotOn,
    groupKeys,
    labelKeys,
    values,
    addGroup(key: ColumnKey) {
      const col = state.columns.find((c) => c.key === key);
      if (col && canGroupColumn(col) && !groupKeys.includes(key)) setGroupKeys([...groupKeys, key]);
    },
    removeGroup: (key: ColumnKey) => setGroupKeys(groupKeys.filter((k) => k !== key)),
    addLabel(key: ColumnKey) {
      if (state.columns.some((c) => c.key === key) && !labelKeys.includes(key)) engine.setPivot({ pivotColumns: [...labelKeys, key] });
    },
    removeLabel: (key: ColumnKey) => engine.setPivot({ pivotColumns: labelKeys.filter((k) => k !== key) }),
    addValue(key: ColumnKey) {
      const col = state.columns.find((c) => c.key === key);
      if (!col || values.some((v) => v.colKey === key)) return;
      const aggFunc: AggregationFnName = NUMERIC.has(col.dataType ?? '') ? 'sum' : 'count';
      engine.setPivot({ valueColumns: [...values, { colKey: key, aggFunc }] });
    },
    removeValue: (key: ColumnKey) => engine.setPivot({ valueColumns: values.filter((v) => v.colKey !== key) }),
    setAgg: (key: ColumnKey, aggFunc: AggregationFnName) => engine.setPivot({ valueColumns: values.map((v) => (v.colKey === key ? { ...v, aggFunc } : v)) }),
  };
}

/**
 * The panels a `sideBar` option asks for, as keys and the panels of the app's own. A name the host does not provide is left out. `groups` is
 * `groupPanel` when the group panel is set to live in the side bar: then it is added if missing, and left out when it is `'never'`, or
 * `'onlyWhenGrouping'` with no rows grouped. The chat goes last when `chat` is set, and is dropped when it is not.
 */
export function listPanels<P extends { key: string }>(
  wanted: Array<string | P> | undefined,
  defaults: string[],
  provided: (name: string) => boolean,
  o: { groupPanel?: 'always' | 'onlyWhenGrouping' | 'never'; grouped?: boolean; chat?: boolean } = {}
): Array<string | P> {
  let list: Array<string | P> = wanted ?? defaults;
  if (o.chat && !list.some((p) => (typeof p === 'string' ? p : p.key) === 'chat')) list = [...list, 'chat'];
  if (!o.chat) list = list.filter((p) => p !== 'chat');
  if (o.groupPanel) {
    const show = o.groupPanel === 'always' || (o.groupPanel === 'onlyWhenGrouping' && o.grouped === true);
    list = list.filter((p) => p !== 'groups');
    if (show) list = [...list, 'groups'];
  }
  return list.filter((p) => typeof p !== 'string' || provided(p));
}

/** One line that says what a column's filter does. */
export function filterSummary<T>(filters: ColumnFilter[], col: ColumnDef<T>): string {
  return filters
    .map((f) => {
      if (f.operator === 'in' || f.operator === 'notIn') {
        const n = Array.isArray(f.value) ? f.value.length : 1;
        return `${f.operator === 'in' ? '' : '≠ '}${n}`;
      }
      return (filterConditions(f) ?? [f]).map((c) => filterToText({ ...c, colKey: f.colKey }, col) || String(c.operator)).join(f.extraLogic === 'OR' ? ' | ' : ' & ');
    })
    .join(' & ');
}
