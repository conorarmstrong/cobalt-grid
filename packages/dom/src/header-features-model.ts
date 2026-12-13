import type { ColumnDef, ColumnFilter } from '@cobalt-grid/core';
import { COMPONENT_FILTER_OPERATOR, filterConditions } from '@cobalt-grid/core/internal';
import type { FilterText, HeaderFeatures } from './features.js';
import { headerCellId, utilities, zoneOf, type FilterCellModel, type HeaderColumn, type HeaderModelInput, type HeaderRowModel, type HeaderTranslate } from './model/header-model.js';

// The part of the header features the model reads: the style an app gave a header, and the row of floating filter cells. A static header
// draws from these. The rest of the header features write into the DOM, and load with the live header, in `header-features.ts`.

/** React's unitless style properties, which take a number as it is */
const UNITLESS = /^(animation-iteration-count|aspect-ratio|border-image-outset|border-image-slice|border-image-width|box-flex|box-flex-group|box-ordinal-group|column-count|columns|flex|flex-grow|flex-positive|flex-shrink|flex-negative|flex-order|font-weight|grid-area|grid-row|grid-row-end|grid-row-span|grid-row-start|grid-column|grid-column-end|grid-column-span|grid-column-start|line-clamp|line-height|opacity|order|orphans|scale|tab-size|widows|z-index|zoom)$/;

/** The style an app gave a header, as CSS declarations: names in camel case or kebab case, and numbers in pixels. */
export function styleOf(style: Record<string, string | number> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!style) return out;
  for (const k of Object.keys(style)) {
    const v = style[k];
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') continue;
    const name = k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/^ms-/, '-ms-');
    out[name] = typeof v === 'number' && v !== 0 && !k.startsWith('--') && !UNITLESS.test(name) ? `${v}px` : String(v);
  }
  return out;
}


function lockedFilterText<T>(filters: ColumnFilter[], col: ColumnDef<T>, t: HeaderTranslate, text: FilterText): string | null {
  const { filterToText } = text;
  const own = (op: string) =>
    op === COMPONENT_FILTER_OPERATOR || (col.filterOperators ?? []).some((o) => typeof o === 'object' && o.key === op);
  const first = filters[0];
  if (filters.length === 1 && (!first.extraConditions?.length || filterToText(first, col as ColumnDef<unknown>)) && !own(String(first.operator))) return null;
  const word = (logic: 'AND' | 'OR') => ` ${logic === 'OR' ? t('or') : t('and')} `;
  const one = (f: ColumnFilter) => {
    const own1 = (col.filterOperators ?? []).find((o) => typeof o === 'object' && o.key === f.operator);
    const text = own1 && typeof own1 === 'object' ? own1.label : filterToText(f, col as ColumnDef<unknown>) || String(f.operator);
    return f.value != null && own1 ? `${text} ${String(f.value)}` : text;
  };
  return filters
    .map((f) => {
      const parts = filterConditions(f) ?? [f];
      return parts.map(one).join(word(f.extraLogic ?? 'AND'));
    })
    .join(word('AND'));
}


export function filterRow<T>(input: HeaderModelInput<T>): HeaderRowModel<T> {
  const { layout, state, gridId, t } = input;
  const cell = (ci: number): FilterCellModel<T> => {
    const col = layout.columns[ci] as HeaderColumn<T>;
    const { style, cls } = zoneOf(layout, ci);
    const filterable = col.filterable !== false && col.dataType !== 'sparkline';
    const filters = state.filters.filter((f) => f.colKey === col.key);
    const filter = filters[0];
    let mode: FilterCellModel<T>['mode'] = 'none';
    let lockedText: string | null = null;
    if (filterable) {
      lockedText = filters.length > 0 && input.text ? lockedFilterText(filters, col, t, input.text) : null;
      if (input.slots?.wants('floatingFilter', col)) mode = 'slot';
      else if (lockedText !== null) mode = 'locked';
      else if (col.options && (col.dataType === 'badge' || col.dataType === 'select')) mode = 'select';
      else mode = 'input';
    }
    return {
      type: 'filter',
      key: col.key,
      cls: `cg-floating-filter-cell${cls}${input.focus?.level === 'filter' && input.focus.ci === ci ? ' cg-header-focused' : ''}`,
      style,
      attrs: { id: headerCellId(gridId, 'filter', ci), role: 'gridcell', 'aria-colindex': String(ci + 1), 'data-filter-col': col.key },
      col,
      ci,
      filterable,
      mode,
      filter,
      filters,
      lockedText,
      slotted: mode === 'slot',
    };
  };
  const left: FilterCellModel<T>[] = [];
  for (let ci = 0; ci < layout.leftCount; ci++) left.push(cell(ci));
  const center: FilterCellModel<T>[] = [];
  for (let ci = input.colStart; ci < input.colEnd; ci++) center.push(cell(ci));
  const right: FilterCellModel<T>[] = [];
  for (let ci = layout.centerEnd; ci < layout.columns.length; ci++) right.push(cell(ci));
  const u = utilities(layout, 'filter', input);
  return { kind: 'filter', key: 'filter', cls: 'cg-header-row cg-floating-filter-row', ariaRowIndex: 0, centerWidth: layout.centerWidth, leading: u.leading, left, center, right, trailing: u.trailing, ordered: false, centerOrder: 0 };
}


/** What a model needs of the header features. The functions take the grid's own type at each call. */
export const headerModelFeatures = { styleOf, filterRow } as unknown as HeaderFeatures<Record<string, unknown>>;
