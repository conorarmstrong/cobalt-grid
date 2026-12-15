import { getCellValue, type FilterRowsOptions } from '../data-pipeline.js';
import { foldCase } from '../filter-compile.js';
import { sortRows } from '../sort-rows.js';
import { foldAccents, parseSearchTerms } from '../filter-match.js';
import { cellText } from '../rich-types.js';
import type { ColumnDef, GridOptions, GridRow, GridState } from '../types.js';
import { filterInWorker, sortInWorker } from './worker-sort.js';
import { resolveSortType } from './sort-types.js';

/**
 * Orders rows that passed a quick search by how well they match, best first. Each search word scores
 * 3 when it is the whole cell text, 2 when the text starts with it and 1 when it is inside the text,
 * taking the best cell. The row's score is the sum. More matching cells breaks a tie. Equal rows keep
 * their order. Returns the same array when there is nothing to rank by.
 */
export function rankBySearch<T>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  quickSearch: string,
  options: FilterRowsOptions<T> | undefined
): GridRow<T>[] {
  const raw = quickSearch.trim();
  if (!raw || rows.length < 2) return rows;
  const locale = columns.find((c) => c.locale)?.locale;
  const fold = (t: string) => (options?.ignoreAccents ? foldAccents(foldCase(t, locale)) : foldCase(t, locale));
  const words = parseSearchTerms(fold(raw), options?.search).include;
  if (words.length === 0) return rows;
  const chosen = options?.search?.columns;
  const searchable = columns.filter(
    (c) => c.dataType !== 'sparkline' && c.dataType !== 'actions' && (!chosen || chosen.includes(c.key))
  );
  const n = rows.length;
  const quality = new Float64Array(n);
  const cells = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const best = new Array<number>(words.length).fill(0);
    let hit = 0;
    for (const col of searchable) {
      const v = getCellValue(rows[i], col);
      if (v === null || v === undefined || v === '') continue;
      const text = fold(cellText(v, col));
      let any = false;
      for (let w = 0; w < words.length; w++) {
        const at = text.indexOf(words[w]);
        if (at < 0) continue;
        any = true;
        const level = text.length === words[w].length ? 3 : at === 0 ? 2 : 1;
        if (level > best[w]) best[w] = level;
      }
      if (any) hit++;
    }
    let sum = 0;
    for (const b of best) sum += b;
    quality[i] = sum;
    cells[i] = hit;
  }
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  idx.sort((a, b) => quality[b] - quality[a] || cells[b] - cells[a] || a - b);
  const out: GridRow<T>[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = rows[idx[i]];
  return out;
}

/** The sort step: named sort types, then search ranking, then `postSort`. `options` are the grid's. */
export function sortWithExtras<T>(
  rows: GridRow<T>[],
  state: GridState<T>,
  options: Pick<GridOptions<T>, 'sortTypes' | 'postSort' | 'sortWorker'>,
  refresh?: () => void
): GridRow<T>[] {
  const { sortTypes, postSort, sortWorker } = options;
  let sorted =
    (sortWorker && refresh && sortInWorker(sortWorker, rows, state.columns, state.sortModel, refresh)) ||
    sortRows(rows, state.columns, state.sortModel, (name) => resolveSortType(name, sortTypes));
  if (state.filterOptions?.search?.rank) sorted = rankBySearch(sorted, state.columns, state.quickSearch, state.filterOptions);
  const out = postSort?.(sorted, { sortModel: state.sortModel, columns: state.columns, quickSearch: state.quickSearch });
  return Array.isArray(out) ? out : sorted;
}

/** The filter step: in the worker when `sortWorker.filter` is on and the filter can go there. Gives nothing when the page should filter. */
export function filterWithWorker<T>(
  rows: GridRow<T>[],
  state: GridState<T>,
  options: Pick<GridOptions<T>, 'sortWorker'>,
  refresh: () => void
): GridRow<T>[] | undefined {
  const w = options.sortWorker;
  return w && filterInWorker(w, rows, state.columns, state.filters, state.compoundFilter, state.quickSearch, state.filterOptions, refresh);
}
