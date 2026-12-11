import type { AggregationFnName, ColumnDef, GridEngine, GridState } from '@cobalt-grid/core';
import type { MenuEntry } from './menuTree.js';
import type { LocaleKey, Translate } from './locale.js';

const NUMERIC = new Set(['number', 'currency', 'percent', 'progress', 'rating']);

const NUMBER_CHOICES: Array<[AggregationFnName, LocaleKey]> = [
  ['sum', 'totalSum'],
  ['avg', 'totalAvg'],
  ['min', 'totalMin'],
  ['max', 'totalMax'],
  ['count', 'totalCount'],
  ['median', 'totalMedian'],
  ['stdDev', 'totalStdDev'],
  ['variance', 'totalVariance'],
  ['range', 'totalRange'],
  ['distinctCount', 'totalDistinct'],
];
const OTHER_CHOICES: Array<[AggregationFnName, LocaleKey]> = [
  ['count', 'totalCount'],
  ['distinctCount', 'totalDistinct'],
  ['uniqueValues', 'totalUnique'],
  ['first', 'totalFirst'],
  ['last', 'totalLast'],
];

/** True when something in the grid shows totals, so a choice of total would have an effect. */
export function showsTotals<T>(s: GridState<T>): boolean {
  if (s.serverSide.enabled || s.pivot.enabled) return false;
  return s.grouping.columns.length > 0 || s.totals.groupTotals !== null || s.totals.grandTotal !== null || Boolean(s.treeData.enabled && s.treeData.aggregate);
}

/**
 * The column menu's "Total" entry: a submenu of the functions that suit the column, with the
 * current one ticked. Empty when nothing shows totals or the column has no data to total.
 */
export function totalMenuEntries<T>(column: ColumnDef<T>, engine: GridEngine<T>, state: GridState<T>, t: Translate): MenuEntry[] {
  if (!showsTotals(state) || column.dataType === 'actions' || column.dataType === 'sparkline') return [];
  const current = typeof column.aggFunc === 'string' ? column.aggFunc : null;
  const choices = column.dataType && NUMERIC.has(column.dataType) ? NUMBER_CHOICES : OTHER_CHOICES;
  const pick = (fn: AggregationFnName | null) => () => engine.setColumnAggFunc(column.key, fn);
  return [
    {
      key: 'columnTotal',
      label: t('columnTotal'),
      items: [
        { key: 'totalNone', label: t('totalNone'), checked: column.aggFunc === undefined, onSelect: pick(null) },
        ...choices.map(([fn, label]): MenuEntry => ({ key: `total_${fn}`, label: t(label), checked: current === fn, onSelect: pick(fn) })),
      ],
    },
  ];
}
