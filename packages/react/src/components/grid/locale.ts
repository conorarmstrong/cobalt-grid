/**
 * Every user-visible string in the grid. Pass a partial override through the
 * `localeText` prop to translate or reword the UI.
 */
export const DEFAULT_LOCALE_TEXT = {
  searchPlaceholder: 'Search all columns',
  clearFilters: 'Clear filters',
  undo: 'Undo',
  redo: 'Redo',
  chart: 'Chart',
  columns: 'Columns',
  export: 'Export',
  exportCsv: 'CSV (.csv)',
  exportXlsx: 'Excel (.xlsx)',
  exportJson: 'JSON (.json)',
  exportPdf: 'PDF (.pdf)',
  copyMarkdown: 'Copy as Markdown table',
  rows: 'Rows',
  of: 'of',
  selected: 'Selected',
  count: 'Count',
  sum: 'Sum',
  avg: 'Avg',
  min: 'Min',
  max: 'Max',
  page: 'Page',
  pageSize: 'Rows per page',
  firstPage: 'First page',
  prevPage: 'Previous page',
  nextPage: 'Next page',
  lastPage: 'Last page',
  loading: 'Loading',
  noRows: 'No rows to show',
  noMatches: 'No rows match the current filters',
  loadError: 'Could not load rows',
  retry: 'Retry',
  sortAsc: 'Sort ascending',
  sortDesc: 'Sort descending',
  clearSort: 'Clear sort',
  pinLeft: 'Pin left',
  pinRight: 'Pin right',
  unpin: 'Unpin',
  autosizeColumn: 'Autosize this column',
  autosizeAll: 'Autosize all columns',
  groupBy: 'Group by',
  ungroup: 'Remove grouping',
  hideColumn: 'Hide column',
  showAll: 'Show all',
  hideAll: 'Hide all',
  searchColumns: 'Search columns',
  filter: 'Filter',
  filterPlaceholder: 'Filter',
  filterValues: 'Values',
  filterCondition: 'Condition',
  filterSearchValues: 'Search values',
  selectAll: 'Select all',
  blanks: '(Blanks)',
  clear: 'Clear',
  and: 'and',
  tooManyValues: 'Showing the first {n} values. Search to narrow.',
  opContains: 'Contains',
  opNotContains: 'Does not contain',
  opEquals: 'Equals',
  opNotEquals: 'Does not equal',
  opStartsWith: 'Starts with',
  opEndsWith: 'Ends with',
  opGt: 'Greater than',
  opGte: 'Greater than or equal',
  opLt: 'Less than',
  opLte: 'Less than or equal',
  opBetween: 'Between',
  opBefore: 'Before',
  opAfter: 'After',
  opIsEmpty: 'Is blank',
  opIsNotEmpty: 'Is not blank',
  opRegex: 'Matches regex',
  copy: 'Copy',
  copyWithHeaders: 'Copy with headers',
  cut: 'Cut',
  paste: 'Paste',
  clearCells: 'Clear cells',
  chartRange: 'Chart selection',
  groupPanelHint: 'Drag a column header here to group rows',
  selectAllRows: 'Select all rows',
  selectRow: 'Select row',
  dragRow: 'Drag to reorder',
  toggleGroup: 'Expand or collapse',
  toggleDetail: 'Show or hide details',
  columnMenu: 'Column menu',
  formulaPlaceholder: 'Select a cell, or type a formula such as =SUM(B1:B5)',
  fillHandle: 'Drag to fill',
  announceSorted: 'Sorted by {col} {dir}',
  announceSortCleared: 'Sort cleared',
  announceFiltered: '{n} rows shown',
  ascending: 'ascending',
  descending: 'descending',
  toolbarLabel: 'Grid toolbar',
  formulaLabel: 'Formula',
} as const;

export type LocaleKey = keyof typeof DEFAULT_LOCALE_TEXT;
export type LocaleText = Record<LocaleKey, string>;
export type Translate = (key: LocaleKey, vars?: Record<string, string | number>) => string;

export function createTranslator(overrides?: Partial<LocaleText>): Translate {
  const table: LocaleText = overrides
    ? { ...DEFAULT_LOCALE_TEXT, ...overrides }
    : DEFAULT_LOCALE_TEXT;
  return (key, vars) => {
    let text: string = table[key] ?? key;
    if (vars) {
      for (const k of Object.keys(vars)) text = text.replace(`{${k}}`, String(vars[k]));
    }
    return text;
  };
}
