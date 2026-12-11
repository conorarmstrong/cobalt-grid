import { formatCellValue } from './data-pipeline.js';
import type { ColumnDef, GridRow } from './types.js';

/** Most matches a find collects. The search stops there, so a one-letter query on a huge grid still ends. */
export const FIND_MATCH_CAP = 10000;

/** A cell that matched, by position in the rows and columns searched. */
export interface FindCell {
  rowIndex: number;
  colIndex: number;
}

/** A find that runs in slices, so a large grid is searched without freezing the page. */
export interface FindSearch {
  /** Matching cells so far, by row and then by column */
  readonly matches: FindCell[];
  /** True once every row was searched, or the cap was reached */
  readonly done: boolean;
  /** True when the search stopped at `FIND_MATCH_CAP` */
  readonly capped: boolean;
  /** Search for up to `budgetMs`. Returns `done`. */
  step(budgetMs: number): boolean;
}

/** A case-blind pattern for plain text, or null for empty text. Nothing in the text is a pattern. */
export function findPattern(query: string): RegExp | null {
  if (query === '') return null;
  return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
}

/**
 * The text a cell shows, which is what a find reads. Columns that draw no text, such as sparklines,
 * ratings and checkboxes, have none.
 */
export function findCellText<T>(value: unknown, row: GridRow<T>, column: ColumnDef<T>): string {
  switch (column.dataType) {
    case 'sparkline':
    case 'rating':
    case 'progress':
    case 'boolean':
      return '';
    case 'badge':
    case 'select': {
      const opt = column.options?.find((o) => o.value === value);
      if (opt) return opt.label;
      return value === null || value === undefined ? '' : formatCellValue(value, row, column);
    }
    default:
      return formatCellValue(value, row, column);
  }
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * Starts a search over `rows` and `columns`. `text` gives what a cell shows. Nothing runs until
 * `step` is called, so the caller decides when the page gets its time back.
 */
export function createFindSearch<T>(options: {
  rows: ReadonlyArray<GridRow<T> | undefined>;
  columns: ReadonlyArray<ColumnDef<T>>;
  pattern: RegExp;
  text: (row: GridRow<T>, rowIndex: number, column: ColumnDef<T>, colIndex: number) => string;
  cap?: number;
}): FindSearch {
  const { rows, columns, pattern, text } = options;
  const cap = options.cap ?? FIND_MATCH_CAP;
  const matches: FindCell[] = [];
  let next = 0;
  let capped = false;
  const search: FindSearch = {
    matches,
    get done() {
      return capped || next >= rows.length;
    },
    get capped() {
      return capped;
    },
    step(budgetMs) {
      const end = now() + budgetMs;
      while (next < rows.length && !capped) {
        const row = rows[next];
        const r = next++;
        if (row && row.kind !== 'group' && row.kind !== 'detail' && row.kind !== 'loading') {
          for (let c = 0; c < columns.length; c++) {
            if (pattern.test(text(row, r, columns[c], c))) {
              matches.push({ rowIndex: r, colIndex: c });
              if (matches.length >= cap) {
                capped = true;
                break;
              }
            }
          }
        }
        if ((r & 255) === 255 && now() > end) break;
      }
      return search.done;
    },
  };
  return search;
}
