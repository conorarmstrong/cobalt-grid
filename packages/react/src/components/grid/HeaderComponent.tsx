import React from 'react';
import type { ColumnDef, SortDirection } from '@cobalt-grid/core';
import { Icon } from './icons.js';
import type { Translate } from './locale.js';

/** What a column's `headerComponent` is given. */
export interface HeaderComponentParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  /** The column title */
  title: string;
  /** The sort on this column, or null */
  sortDirection: SortDirection | null;
  /** The column's place in a multi-column sort, from 1. Null when it is not sorted. */
  sortOrder: number | null;
  /** How many columns the sort holds */
  sortCount: number;
  /** A filter is set on the column */
  filtered: boolean;
  /** The column can be sorted: `sortable` is not `false` */
  sortable: boolean;
  /** Sort as a header click does. `multi` adds the column to the sort. The grid's `multiSortKey` of `'always'` or `'never'` still decides. */
  toggleSort: (multi?: boolean) => void;
  /** Open the column menu below `anchor`, on its main tab or the filter tab. Does nothing when the menu is off for this column. */
  openMenu: (anchor: Element, tab?: 'general' | 'filter') => void;
  /** The grid's own sort arrow and order number, ready to place. Null when the column is not sorted. */
  sortIndicator: React.ReactNode;
  /** The grid's filter button, ready to place. Null when the column has no filter set. */
  filterButton: React.ReactNode;
  /** The grid's menu button, ready to place. Null when the menu is off for this column. */
  menuButton: React.ReactNode;
}

interface Inputs<T> {
  col: ColumnDef<T>;
  t: Translate;
  sort: { direction: SortDirection; order: number } | null;
  sortCount: number;
  filtered: boolean;
  menuOn: boolean;
  toggleSort: (multi?: boolean) => void;
  openMenu: (anchor: Element, tab: 'general' | 'filter') => void;
}

/** The parameters for a `headerComponent`, with the grid's own controls built for it to place. */
function headerComponentParams<T>(i: Inputs<T>): HeaderComponentParams<T> {
  const { col, t } = i;
  return {
    column: col,
    title: col.title,
    sortDirection: i.sort?.direction ?? null,
    sortOrder: i.sort?.order ?? null,
    sortCount: i.sortCount,
    filtered: i.filtered,
    sortable: col.sortable !== false,
    toggleSort: i.toggleSort,
    openMenu: (anchor, tab = 'general') => {
      if (i.menuOn) i.openMenu(anchor, tab);
    },
    sortIndicator: i.sort ? (
      <span className="cg-sort-indicator">
        <Icon name={i.sort.direction === 'asc' ? 'sortAsc' : 'sortDesc'} size={12} />
        {i.sortCount > 1 && <span className="cg-sort-order">{i.sort.order}</span>}
      </span>
    ) : null,
    filterButton: i.filtered ? (
      <button
        type="button"
        className="cg-header-btn cg-header-btn-active"
        tabIndex={-1}
        aria-label={t('filter')}
        onClick={(e) => {
          e.stopPropagation();
          i.openMenu(e.currentTarget, 'filter');
        }}
      >
        <Icon name="filter" size={12} />
      </button>
    ) : null,
    menuButton: i.menuOn ? (
      <button
        type="button"
        className="cg-header-btn cg-header-menu-btn"
        tabIndex={-1}
        aria-label={`${t('columnMenu')}: ${col.title}`}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.stopPropagation();
          i.openMenu(e.currentTarget, 'general');
        }}
      >
        <Icon name="menu" size={12} />
      </button>
    ) : null,
  };
}

/** The content of a header cell drawn by the column's `headerComponent`. */
export function renderHeaderComponent<T>(i: Inputs<T> & { render: (params: HeaderComponentParams<T>) => React.ReactNode }): React.ReactNode {
  return i.render(headerComponentParams(i));
}
