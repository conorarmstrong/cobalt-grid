import React, { useEffect, useRef, useState } from 'react';
import type { GridEngine, GridState } from '@cobalt-grid/core';
import { Icon } from './icons.js';
import type { Translate } from './locale.js';

/** A choice in the page size list: a number of rows, or `'all'` for every row on one page */
export type PageSizeOption = number | 'all';

export const DEFAULT_PAGE_SIZES: PageSizeOption[] = [25, 50, 100, 250, 500];

/** What `renderPager` is given */
export interface PagerParams {
  /** Zero-based */
  pageIndex: number;
  pageSize: number;
  pageCount: number;
  /** Rows after filtering */
  rowCount: number;
  /** The sizes on offer. Empty when `autoPageSize` picks the size. */
  pageSizes: PageSizeOption[];
  /** True while `'all'` is the chosen size */
  allSelected: boolean;
  setPageIndex: (pageIndex: number) => void;
  setPageSize: (size: PageSizeOption) => void;
}

/**
 * The page numbers to show, as zero-based indexes, with `'gap'` where some are left out. The first and
 * last pages and the ones beside the current page always show. The count stays the same as you move.
 */
export function pageWindow(current: number, count: number): Array<number | 'gap'> {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const last = count - 1;
  if (current <= 3) return [0, 1, 2, 3, 4, 'gap', last];
  if (current >= last - 3) return [0, 'gap', last - 4, last - 3, last - 2, last - 1, last];
  return [0, 'gap', current - 1, current, current + 1, 'gap', last];
}

export interface PagerProps<T> {
  state: GridState<T>;
  engine: GridEngine<T>;
  t: Translate;
  locale?: string;
  pageSizes?: PageSizeOption[];
  autoPageSize?: boolean;
  pageButtons?: boolean;
  renderPager?: (params: PagerParams) => React.ReactNode;
}

export function Pager<T>({ state, engine, t, locale, pageSizes, autoPageSize, pageButtons, renderPager }: PagerProps<T>) {
  const { pagination } = state;
  const rowCount = state.filteredRowCount;
  const num = (n: number) => n.toLocaleString(locale);
  const [all, setAll] = useState(false);
  const lastSet = useRef(0);
  const allSize = Math.max(1, rowCount);

  const setPageSize = (size: PageSizeOption) => {
    if (size === 'all') {
      setAll(true);
      lastSet.current = allSize;
      engine.setPageSize(allSize);
    } else {
      setAll(false);
      engine.setPageSize(size);
    }
  };

  // 'All' follows the row count as filters change. A size set from outside ends it.
  useEffect(() => {
    if (!all) return;
    if (pagination.pageSize === lastSet.current) {
      if (pagination.pageSize !== allSize) {
        lastSet.current = allSize;
        engine.setPageSize(allSize);
      }
    } else if (pagination.pageSize !== allSize) {
      setAll(false);
    }
  }, [all, allSize, engine, pagination.pageSize]);

  const sizes = autoPageSize ? [] : pageSizes ?? DEFAULT_PAGE_SIZES;
  // A size that is set but not on the list still shows, so the box never lies
  const shownSizes: PageSizeOption[] = [...sizes];
  if (!autoPageSize && !all && !sizes.includes(pagination.pageSize)) {
    const numbers = sizes.filter((s): s is number => s !== 'all');
    shownSizes.length = 0;
    shownSizes.push(...[...numbers, pagination.pageSize].sort((x, y) => x - y), ...sizes.filter((s) => s === 'all'));
  }

  if (renderPager) {
    return (
      <>
        {renderPager({
          pageIndex: pagination.pageIndex,
          pageSize: pagination.pageSize,
          pageCount: state.pageCount,
          rowCount,
          pageSizes: shownSizes,
          allSelected: all,
          setPageIndex: (i) => engine.setPageIndex(i),
          setPageSize,
        })}
      </>
    );
  }

  const atStart = pagination.pageIndex <= 0;
  const atEnd = pagination.pageIndex >= state.pageCount - 1;
  return (
    <div className="cg-status-group cg-pagination">
      {!autoPageSize && shownSizes.length > 0 && (
        <label className="cg-page-size">
          {t('pageSize')}
          <select
            className="cg-input cg-input-sm"
            value={all ? 'all' : pagination.pageSize}
            onChange={(e) => setPageSize(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          >
            {shownSizes.map((n) => (
              <option key={n} value={n}>
                {n === 'all' ? t('pageAll') : n}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="button" className="cg-btn cg-btn-icon" disabled={atStart} onClick={() => engine.setPageIndex(0)} aria-label={t('firstPage')} title={t('firstPage')}>
        <Icon name="chevronsLeft" />
      </button>
      <button type="button" className="cg-btn cg-btn-icon" disabled={atStart} onClick={() => engine.setPageIndex(pagination.pageIndex - 1)} aria-label={t('prevPage')} title={t('prevPage')}>
        <Icon name="chevronLeft" />
      </button>
      {pageButtons ? (
        <nav className="cg-page-buttons" aria-label={t('pagerLabel')}>
          {pageWindow(pagination.pageIndex, state.pageCount).map((p, i) =>
            p === 'gap' ? (
              <span key={`gap-${i}`} className="cg-page-gap" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                className="cg-btn cg-page-btn"
                aria-current={p === pagination.pageIndex ? 'page' : undefined}
                aria-label={t('goToPage', { n: p + 1 })}
                onClick={() => engine.setPageIndex(p)}
              >
                {num(p + 1)}
              </button>
            )
          )}
        </nav>
      ) : (
        <span>
          {t('page')} <strong>{pagination.pageIndex + 1}</strong> {t('of')} {num(state.pageCount)}
        </span>
      )}
      <button type="button" className="cg-btn cg-btn-icon" disabled={atEnd} onClick={() => engine.setPageIndex(pagination.pageIndex + 1)} aria-label={t('nextPage')} title={t('nextPage')}>
        <Icon name="chevronRight" />
      </button>
      <button type="button" className="cg-btn cg-btn-icon" disabled={atEnd} onClick={() => engine.setPageIndex(state.pageCount - 1)} aria-label={t('lastPage')} title={t('lastPage')}>
        <Icon name="chevronsRight" />
      </button>
    </div>
  );
}
