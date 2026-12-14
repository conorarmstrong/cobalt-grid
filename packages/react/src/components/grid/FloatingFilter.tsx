import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ColumnDef, ColumnFilter } from '@cobalt-grid/core';
import type { FilterCellModel } from '@cobalt-grid/dom/header';
import { COMPONENT_FILTER_OPERATOR, filterConditions } from '@cobalt-grid/core/internal';
import { filterToText, parseFloatingFilter } from '@cobalt-grid/core/internal/lazy';
import { ClearButton } from './ClearButton.js';
import type { HeaderContext } from './Header.js';
import type { HeaderBridge } from './DomHeaderSlots.js';
import type { CobaltGridColumn } from './GridRow.js';
import { filterProblemText } from './filterProblem.js';
import { menusPart } from '../lazyParts.js';

// The floating filter boxes of the live header. The static header draws empty boxes, so this loads with the live part.

/**
 * The text of a filter the box cannot edit: several filters or conditions on the column, or a
 * condition of the column's own. Null when the box can show and edit it.
 */
function lockedFilterText<T>(filters: ColumnFilter[], col: ColumnDef<T>, t: HeaderContext<T>['t']): string | null {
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

const idleStatus = () => 'idle' as const;

/** The condition picker beside a floating filter box. Its code comes with the menus, which load as soon as the page is quiet. */
function LazyFloatingOperator<T>({ col, filter, ctx }: { col: ColumnDef<T>; filter: ColumnFilter | undefined; ctx: HeaderContext<T> }) {
  useSyncExternalStore(menusPart.subscribe, menusPart.status, idleStatus);
  useEffect(() => {
    menusPart.request();
  }, []);
  const Picker = menusPart.get()?.FloatingOperatorFilter;
  if (!Picker) return <input className="cg-floating-filter-input" disabled aria-label={`${ctx.t('filter')} ${col.title}`} />;
  return <Picker col={col} filter={filter} engine={ctx.engine} t={ctx.t} />;
}

export function FloatingFilter<T>({
  col,
  filter,
  filters,
  ctx,
}: {
  col: ColumnDef<T>;
  filter: ColumnFilter | undefined;
  /** Every filter on this column */
  filters: ColumnFilter[];
  ctx: HeaderContext<T>;
}) {
  const [text, setText] = useState(() => filterToText(filter, col as ColumnDef<unknown>));
  const lastApplied = useRef(text);

  // Follow external changes (menu filter, clear filters) without fighting the user's typing
  useEffect(() => {
    const external = filterToText(filter, col as ColumnDef<unknown>);
    const mine = parseFloatingFilter(lastApplied.current, col);
    const same =
      (!filter && !mine) || (filter && mine && filterToText(filter, col as ColumnDef<unknown>) === filterToText(mine, col as ColumnDef<unknown>));
    if (!same) {
      lastApplied.current = external;
      setText(external);
    }
  }, [filter, col]);

  const isSetFilter = filter?.operator === 'in' || filter?.operator === 'notIn';
  const opaque = isSetFilter || filter?.operator === 'regex' || filter?.operator === 'isEmpty' || filter?.operator === 'isNotEmpty';

  const Custom = (col as CobaltGridColumn<T>).floatingFilterComponent;
  if (Custom) return <Custom column={col} filter={filter} filters={filters} setFilter={(f) => ctx.engine.setColumnFilter(f && { ...f, colKey: col.key }, col.key)} />;

  const locked = filters.length > 0 ? lockedFilterText(filters, col, ctx.t) : null;
  if (locked !== null) {
    return (
      <input
        className="cg-floating-filter-input"
        readOnly
        value={locked}
        title={ctx.t('filterEditInMenu')}
        aria-label={`${ctx.t('filter')} ${col.title}`}
        aria-description={ctx.t('filterEditInMenu')}
      />
    );
  }

  if (col.options && (col.dataType === 'badge' || col.dataType === 'select')) {
    const current =
      filter?.operator === 'in' && Array.isArray(filter.value) && filter.value.length === 1
        ? String(filter.value[0])
        : '';
    return (
      <select
        className="cg-floating-filter-input"
        value={isSetFilter && !current ? '__multi' : current}
        aria-label={`${ctx.t('filter')} ${col.title}`}
        onChange={(e) => {
          const opt = col.options?.find((o) => String(o.value) === e.target.value);
          ctx.engine.setColumnFilter(
            opt ? { colKey: col.key, operator: 'in', value: [opt.value] } : null,
            col.key
          );
        }}
      >
        <option value="" />
        {isSetFilter && !current && <option value="__multi">…</option>}
        {col.options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  if (col.filterParams?.floatingOperator && !isSetFilter) {
    return <LazyFloatingOperator col={col} filter={filter} ctx={ctx} />;
  }

  const problem = filterProblemText(filter, ctx.engine.getState().columns, ctx.t);
  const apply = (next: string) => {
    setText(next);
    lastApplied.current = next;
    ctx.engine.setColumnFilter(parseFloatingFilter(next, col), col.key);
  };
  return (
    <span className="cg-clearable">
      <input
        className={`cg-floating-filter-input${problem ? ' cg-invalid' : ''}`}
        aria-invalid={problem ? true : undefined}
        title={problem ?? undefined}
        value={opaque ? '' : text}
        placeholder={opaque ? '…' : undefined}
        spellCheck={false}
        aria-label={`${ctx.t('filter')} ${col.title}`}
        onChange={(e) => apply(e.target.value)}
      />
      <ClearButton show={Boolean(filter) || text !== ''} t={ctx.t} onClear={() => apply('')} />
    </span>
  );
}

export function FilterBody<T>({ m, b }: { m: FilterCellModel<T>; b: HeaderBridge<T> }) {
  const { ctx } = b;
  if (!m.filterable) return null;
  const col = m.col;
  const box = <FloatingFilter col={col} filter={m.filter} filters={m.filters} ctx={ctx} />;
  return ctx.renderFloatingFilter
    ? (ctx.renderFloatingFilter({
        column: col,
        colIndex: m.ci,
        filter: m.filters.length === 1 ? m.filters[0] : undefined,
        filters: m.filters,
        setFilter: (f) => ctx.engine.setColumnFilter(f, col.key),
        defaultNode: box,
      }) as React.ReactElement | null)
    : box;
}
