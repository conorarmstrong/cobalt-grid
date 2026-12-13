import { formatCellValue, type ColumnDef, type ColumnFilter, type FilterOperator, type GridRow } from '@cobalt-grid/core';
import type { GridContext } from './context.js';
import { el } from './dom.js';
import { resolveFilterType } from './column-rules.js';
import { filterValueKey, percentBoxText, percentFilterValue, type FilterOperatorKey } from '@cobalt-grid/core/internal';

const MAX_SET_VALUES = 400;
const STUB_ROW = { id: '', data: {} } as unknown as GridRow<never>;

/** Values a set filter reads from the data. */
const DISTINCT_LIMIT = 5000;

export { filterToText, parseFloatingFilter } from '@cobalt-grid/core/internal';

/** True when the floating filter cannot show this filter as text. */
export function isOpaqueFilter(filter: ColumnFilter | undefined): boolean {
  const op = filter?.operator;
  return op === 'in' || op === 'notIn' || op === 'regex' || op === 'isEmpty' || op === 'isNotEmpty';
}

const BUILT_IN_OPERATORS = new Set([
  'contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'endsWith', 'gt', 'gte', 'lt', 'lte',
  'between', 'in', 'notIn', 'isEmpty', 'isNotEmpty', 'regex',
]);

/**
 * True when a column's filters are more than the floating box can show and edit: several filters,
 * several conditions in one, or a condition of a column's own. The box then leaves them alone.
 */
export function isLockedFilter(filters: ColumnFilter[]): boolean {
  if (filters.length > 1) return true;
  const f = filters[0];
  return f !== undefined && ((f.extraConditions?.length ?? 0) > 0 || !BUILT_IN_OPERATORS.has(String(f.operator)));
}

function valueLabel<T extends Record<string, unknown>>(ctx: GridContext<T>, col: ColumnDef<T>, value: unknown): string {
  if (value === null || value === undefined || value === '') return ctx.t('blanks');
  const opt = col.options?.find((o) => o.value === value);
  if (opt) return opt.label;
  return formatCellValue(value, STUB_ROW as unknown as GridRow<T>, col);
}

const opKey = (op: string): FilterOperatorKey => `op${op[0].toUpperCase()}${op.slice(1)}` as FilterOperatorKey;
const opList = (...names: FilterOperator[]): Array<[FilterOperator, FilterOperatorKey]> => names.map((n) => [n, opKey(n)]);
// The same conditions and names as core's TEXT_OPS, NUMBER_OPS and DATE_OPS. Core's file also holds what the
// first load needs, so this module keeps its own copy and a test checks that they agree.
export const TEXT_OPS = opList('contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'endsWith', 'regex', 'isEmpty', 'isNotEmpty');
export const NUMBER_OPS = opList('equals', 'notEquals', 'gt', 'gte', 'lt', 'lte', 'between', 'isEmpty', 'isNotEmpty');
export const DATE_OPS: Array<[FilterOperator, FilterOperatorKey]> = [['equals', 'opEquals'], ['lt', 'opBefore'], ['gt', 'opAfter'], ['between', 'opBetween'], ['isEmpty', 'opIsEmpty'], ['isNotEmpty', 'opIsNotEmpty']];

/**
 * The column menu's filter UI: a condition editor and, where the column has a small set of
 * values, a set filter with a checkbox list. Both write through `engine.setColumnFilter`.
 */
export function buildFilterPanel<T extends Record<string, unknown>>(ctx: GridContext<T>, column: ColumnDef<T>): HTMLElement {
  const { engine, t } = ctx;
  const type = resolveFilterType(column);
  const root = el('div', 'fp');
  const current = () => engine.getState().filters.find((f) => f.colKey === column.key);
  const existing = current();
  const serverSide = engine.getState().serverSide.enabled;
  const distinct: unknown[] = serverSide
    ? column.options?.map((o) => o.value) ?? []
    : engine.getDistinctValues(column.key, DISTINCT_LIMIT);
  const canUseValues = distinct.length > 0 && column.dataType !== 'sparkline';
  const existingIsSet = existing?.operator === 'in' || existing?.operator === 'notIn';
  let mode: 'values' | 'condition' =
    canUseValues && (existingIsSet || (type === 'set' && !existing)) ? 'values' : 'condition';

  const ops = type === 'number' ? NUMBER_OPS : type === 'date' ? DATE_OPS : TEXT_OPS;
  let op: FilterOperator = existing && !existingIsSet ? (existing.operator as FilterOperator) : ops[0][0];
  // A percent filter stores a ratio and the boxes show a percentage
  const isPercent = column.dataType === 'percent' && type === 'number';
  const boxText = (x: unknown) => (isPercent && typeof x === 'number' ? percentBoxText(x, column.locale) : String(x));
  const stored = (x: string) => (isPercent ? percentFilterValue(x, column.locale) : x);
  let v1 = existing && !existingIsSet && existing.value != null ? boxText(existing.value) : '';
  let v2 = existing && !existingIsSet && existing.valueTo != null ? boxText(existing.valueTo) : '';
  let search = '';

  const tabs = el('div', 'seg', { role: 'tablist' });
  const content = el('div');
  root.append(...(canUseValues ? [tabs] : []), content);

  const applyCondition = () => {
    const valueless = op === 'isEmpty' || op === 'isNotEmpty';
    const incomplete = valueless ? false : op === 'between' ? v1 === '' || v2 === '' : v1 === '';
    if (incomplete) {
      engine.setColumnFilter(null, column.key);
      return;
    }
    const filter: ColumnFilter = { colKey: column.key, operator: op };
    if (!valueless) filter.value = stored(v1);
    if (op === 'between') filter.valueTo = stored(v2);
    engine.setColumnFilter(filter);
  };

  const renderCondition = () => {
    // A percent box takes a sign, which a number input cannot hold
    const inputType = type === 'number' && !isPercent ? 'number' : type === 'date' ? 'date' : 'text';
    const select = el('select', undefined, { 'aria-label': t('filterCondition') });
    for (const [value, key] of ops) {
      const o = el('option');
      o.value = value;
      o.textContent = t(key);
      select.appendChild(o);
    }
    select.value = op;
    const first = el('input', undefined, { type: inputType, placeholder: t('filterPlaceholder'), 'aria-label': t('filterPlaceholder') });
    first.value = v1;
    const andLabel = el('span', 'note');
    andLabel.textContent = t('and');
    const second = el('input', undefined, { type: inputType, 'aria-label': t('opBetween') });
    second.value = v2;
    const sync = () => {
      const valueless = op === 'isEmpty' || op === 'isNotEmpty';
      first.hidden = valueless;
      andLabel.hidden = second.hidden = op !== 'between';
    };
    select.addEventListener('change', () => {
      op = select.value as FilterOperator;
      sync();
      applyCondition();
    });
    first.addEventListener('input', () => {
      v1 = first.value;
      applyCondition();
    });
    second.addEventListener('input', () => {
      v2 = second.value;
      applyCondition();
    });
    sync();
    content.replaceChildren(select, first, andLabel, second);
    return first;
  };

  const renderValues = () => {
    const searchBox = el('input', undefined, {
      type: 'search',
      placeholder: t('filterSearchValues'),
      'aria-label': t('filterSearchValues'),
    });
    searchBox.value = search;
    const allBox = el('input', undefined, { type: 'checkbox' });
    const allLabel = el('label', 'ck');
    const allText = el('span');
    allLabel.append(allBox, allText);
    const list = el('div', 'list');
    const note = el('div', 'note');

    const selectedSet = (): Set<unknown> | null => {
      const f = current();
      if (!f || (f.operator !== 'in' && f.operator !== 'notIn')) return null;
      const arr = Array.isArray(f.value) ? f.value : [f.value];
      const keys = new Set(arr.map((v) => filterValueKey(v, column)));
      const chosen = f.operator === 'in';
      return new Set(distinct.filter((v) => keys.has(filterValueKey(v, column)) === chosen));
    };
    const apply = (next: Set<unknown>) => {
      if (next.size >= distinct.length) engine.setColumnFilter(null, column.key);
      else if (distinct.length >= DISTINCT_LIMIT && next.size > distinct.length / 2) {
        // The list was cut short, so name what is left out. Naming what is kept would drop rows never listed.
        engine.setColumnFilter({ colKey: column.key, operator: 'notIn', value: distinct.filter((v) => !next.has(v)) });
      } else engine.setColumnFilter({ colKey: column.key, operator: 'in', value: Array.from(next) });
    };
    const matching = () => {
      const needle = search.trim().toLowerCase();
      return needle ? distinct.filter((v) => valueLabel(ctx, column, v).toLowerCase().includes(needle)) : distinct;
    };

    const refresh = () => {
      const sel = selectedSet();
      const checked = (v: unknown) => (sel ? sel.has(v) : true);
      const m = matching();
      const shown = m.length > MAX_SET_VALUES ? m.slice(0, MAX_SET_VALUES) : m;
      const all = m.every(checked);
      const none = m.every((v) => !checked(v));
      allBox.checked = all;
      allBox.indeterminate = !all && !none;
      allText.textContent = `${t('selectAll')} (${ctx.num(m.length)})`;
      list.replaceChildren(
        ...shown.map((v) => {
          const label = el('label', 'ck');
          const box = el('input', undefined, { type: 'checkbox' });
          box.checked = checked(v);
          box.addEventListener('change', () => {
            const next = new Set(selectedSet() ?? distinct);
            if (box.checked) next.add(v);
            else next.delete(v);
            apply(next);
            refresh();
          });
          const text = el('span');
          text.textContent = valueLabel(ctx, column, v);
          label.append(box, text);
          return label;
        })
      );
      note.textContent = m.length > MAX_SET_VALUES ? t('tooManyValues', { n: MAX_SET_VALUES }) : '';
    };

    searchBox.addEventListener('input', () => {
      search = searchBox.value;
      refresh();
    });
    allBox.addEventListener('change', () => {
      const next = new Set(selectedSet() ?? distinct);
      for (const v of matching()) {
        if (allBox.checked) next.add(v);
        else next.delete(v);
      }
      apply(next);
      refresh();
    });
    refresh();
    content.replaceChildren(searchBox, allLabel, list, note);
    return searchBox;
  };

  const show = (focus: boolean) => {
    for (const b of Array.from(tabs.children)) {
      b.setAttribute('aria-selected', String((b as HTMLElement).dataset.mode === mode));
    }
    const target = mode === 'values' && canUseValues ? renderValues() : renderCondition();
    if (focus) target.focus();
  };

  if (canUseValues) {
    for (const m of ['values', 'condition'] as const) {
      const b = el('button', undefined, { type: 'button', role: 'tab' });
      b.dataset.mode = m;
      b.textContent = t(m === 'values' ? 'filterValues' : 'filterCondition');
      b.addEventListener('click', () => {
        mode = m;
        show(true);
      });
      tabs.appendChild(b);
    }
  }
  show(false);
  return root;
}
