import type { ColumnDef, ColumnFilter, FilterOperator } from '@cobalt-grid/core';
import { filterConditions } from '@cobalt-grid/core/internal';
import { filterToText } from '@cobalt-grid/core/internal/lazy';
import type { LocaleKey, Translate } from './locale.js';

/** One entry of the condition list in the filter menu. */
export interface OperatorChoice {
  key: string;
  label: string;
  /** Takes no value box */
  valueless: boolean;
  between: boolean;
  /** The value is one of the named date ranges */
  relative?: boolean;
}

const LABELS: Partial<Record<FilterOperator, LocaleKey>> = {
  contains: 'opContains',
  notContains: 'opNotContains',
  equals: 'opEquals',
  notEquals: 'opNotEquals',
  startsWith: 'opStartsWith',
  endsWith: 'opEndsWith',
  regex: 'opRegex',
  isEmpty: 'opIsEmpty',
  isNotEmpty: 'opIsNotEmpty',
  gt: 'opGt',
  gte: 'opGte',
  lt: 'opLt',
  lte: 'opLte',
  between: 'opBetween',
  relative: 'opRelative',
};

const choice = (key: string, label: string): OperatorChoice => ({
  key,
  label,
  valueless: key === 'isEmpty' || key === 'isNotEmpty',
  between: key === 'between',
  relative: key === 'relative',
});

/**
 * The conditions the menu offers for a column. Without `filterOperators` it is the usual list for
 * the column type. With it, built-in names keep their place in the order given and objects add
 * the column's own conditions. `in` and `notIn` are the value list, so they are not conditions.
 */
export function operatorChoices<T>(
  column: ColumnDef<T>,
  defaults: Array<[FilterOperator, LocaleKey]>,
  t: Translate
): OperatorChoice[] {
  const given = column.filterOperators;
  if (!given || given.length === 0) {
    const out = defaults.map(([key, label]) => choice(key, t(label)));
    // Named date ranges are offered only where the column asks for them
    if (column.filterParams?.relativeDates && defaults.some(([k]) => k === 'between')) out.push(choice('relative', t('opRelative')));
    return out;
  }
  const out: OperatorChoice[] = [];
  for (const o of given) {
    if (typeof o === 'object' && o !== null) {
      out.push({ key: o.key, label: o.label, valueless: o.valueless === true, between: false });
    } else {
      const label = defaults.find(([k]) => k === o)?.[1] ?? LABELS[o];
      if (label) out.push(choice(o, t(label)));
    }
  }
  return out.length > 0 ? out : defaults.map(([key, label]) => choice(key, t(label)));
}

/**
 * The filter the menu shows for a column. Filters set from code can leave several on one column,
 * all of which apply. They are shown as one filter of several conditions, joined by AND, so
 * editing it does not drop the rest. When one of them joins its own conditions by OR they cannot
 * be shown as one, and the first is shown.
 */
export function columnFilterForMenu(filters: ColumnFilter[], colKey: string): ColumnFilter | undefined {
  const mine = filters.filter((f) => f.colKey === colKey);
  if (mine.length <= 1) return mine[0];
  const joinsByOr = (f: ColumnFilter) => f.extraLogic === 'OR' && (f.extraConditions?.length ?? 0) > 0;
  if (mine.some(joinsByOr)) return mine[0];
  const [first, ...rest] = mine;
  const extras = [...(first.extraConditions ?? [])];
  for (const f of rest) {
    const { colKey: _k, extraConditions, extraLogic: _l, ...cond } = f;
    extras.push(cond, ...(extraConditions ?? []));
  }
  return { ...first, extraLogic: 'AND', extraConditions: extras };
}

const isSetFilter = (f: ColumnFilter) => f.operator === 'in' || f.operator === 'notIn';

/** A column's filters split for a menu that holds a value list and a condition together. */
export function multiFilterParts(filters: ColumnFilter[], colKey: string): { set: ColumnFilter | undefined; condition: ColumnFilter | undefined } {
  const mine = filters.filter((f) => f.colKey === colKey);
  return { set: mine.find(isSetFilter), condition: columnFilterForMenu(mine.filter((f) => !isSetFilter(f)), colKey) };
}

/** `filters` with one half of a column's multi filter replaced. The other half stays. */
export function withMultiPart(filters: ColumnFilter[], colKey: string, part: 'set' | 'condition', next: ColumnFilter | null): ColumnFilter[] {
  const keep = filters.filter((f) => f.colKey !== colKey || (part === 'set' ? !isSetFilter(f) : isSetFilter(f)));
  return next ? [...keep, next] : keep;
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
