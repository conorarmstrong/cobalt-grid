/**
 * Every user-visible string in the element. The keys and the English text match the
 * React grid's `localeText`, so a pack such as `@cobalt-grid/react/locales/de` can be
 * assigned to `element.localeText` as it is.
 */
export const DEFAULT_LOCALE = {
  searchPlaceholder: 'Search all columns',
  clearFilters: 'Clear filters',
  columns: 'Columns',
  rows: 'Rows',
  of: 'of',
  selected: 'Selected',
  count: 'Count',
  sum: 'Sum',
  avg: 'Avg',
  page: 'Page',
  pageSize: 'Rows per page',
  firstPage: 'First page',
  prevPage: 'Previous page',
  nextPage: 'Next page',
  lastPage: 'Last page',
  noRows: 'No rows to show',
  loadError: 'Could not load rows',
  loadFailed: 'Part of the grid could not be loaded. Check your connection and try again.',
  noMatches: 'No rows match the current filters',
  sortAsc: 'Sort ascending',
  sortDesc: 'Sort descending',
  clearSort: 'Clear sort',
  pinLeft: 'Pin left',
  pinRight: 'Pin right',
  unpin: 'Unpin',
  autosizeColumn: 'Autosize this column',
  autosizeAll: 'Autosize all columns',
  hideColumn: 'Hide column',
  showAll: 'Show all',
  filter: 'Filter',
  filterPlaceholder: 'Filter',
  filterValues: 'Values',
  filterCondition: 'Condition',
  filterSearchValues: 'Search values',
  selectAll: 'Select all',
  blanks: '(Blanks)',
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
  toggleGroup: 'Expand or collapse',
  columnMenu: 'Column menu',
  announceSorted: 'Sorted by {col} {dir}',
  announceSortCleared: 'Sort cleared',
  announceFiltered: '{n} rows shown',
  ascending: 'ascending',
  descending: 'descending',
  toolbarLabel: 'Grid toolbar',
  exportCsv: 'CSV',
  exportXlsx: 'XLSX',
  exportPdf: 'PDF',
  loading: 'Loading',
  retry: 'Retry',
  zoom: 'Zoom',
  zoomReset: 'Back to 100%',
  ratingLabel: '{n} / 5',
  sparklineLabel: 'Sparkline',
  toggleDetail: 'Show or hide details',
  groupPanelHint: 'Drag a column header here to group rows',
  groupBy: 'Group by',
  ungroup: 'Remove grouping',
  announceColumnMoved: 'Moved {col} to position {n}',
  announceColumnResized: '{col} width {n} pixels',
  announceGroupCollapsed: '{group} collapsed',
  announceGroupExpanded: '{group} expanded',
  defaultColumnTitle: 'Col {n}',
} as const;

export type LocaleKey = keyof typeof DEFAULT_LOCALE;
export type LocaleText = Record<LocaleKey, string>;
export type Translate = (key: LocaleKey, vars?: Record<string, string | number>) => string;

export function createTranslator(overrides?: Partial<Record<string, string>>): Translate {
  return (key, vars) => {
    let text: string = overrides?.[key] ?? DEFAULT_LOCALE[key] ?? key;
    if (vars) for (const k of Object.keys(vars)) text = text.split(`{${k}}`).join(String(vars[k]));
    return text;
  };
}
