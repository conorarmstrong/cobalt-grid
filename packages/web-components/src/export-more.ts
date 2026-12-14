// The exports and the file import the element does not carry in its first load: JSON Lines, Arrow,
// Parquet, Excel XML, background writing, print, the hooks around a download, and reading a file into
// the rows. This module loads the first time one of them is used.
import './locale-late.js';
import { escapeHtml, exportPart, textPart } from '@cobalt-grid/core/internal';
import type { GridImportOptions, GridImportResult, ImportHost } from '@cobalt-grid/core/internal/import-file';
import type {
  CellMerge,
  CellNote,
  ArrowExportOptions,
  BackgroundExportOptions,
  BackgroundExportResult,
  ColumnDef,
  CsvExportOptions,
  ExcelXmlOptions,
  JsonExportOptions,
  PdfExportOptions,
  XlsxExportOptions,
  ExportEvent,
  ExportKind,
  ExportShape,
  GridEngine,
  GridRow,
  ServerFetchResult,
  ParquetExportOptions,
} from '@cobalt-grid/core';
import { createTranslator } from './locale.js';

/** Which rows and columns an export holds. */
export interface ExportSelect {
  /**
   * `'all'`, the default, is every row that passes the filters, in sort order. `'page'` is the rows now on show.
   * `'selected'` is the rows ticked with `row-selection`.
   */
  rows?: 'all' | 'selected' | 'page';
  /** Keys of the columns to write, in that order. Hidden columns may be listed. Default is the visible columns. */
  columns?: string[];
}

/** What every export of the element takes to choose and shape what is written. */
export type ElementExportShape<T> = ExportShape<T> & ExportSelect;

/** What `exportAs` takes to get every row of a server-side grid, in place of the rows loaded so far. */
export interface ElementServerExport {
  /** Server-side grids, with `rows: 'all'`: fetch every row for the sort, filters and search from the data source before writing. Default false. */
  allFromServer?: boolean;
  /** With `allFromServer`: stop after this many rows. The file is written and a notice says it is cut short. */
  maxRows?: number;
  /** With `allFromServer`: stops the fetch. No file is written. */
  signal?: AbortSignal;
  /** With `allFromServer`: called after each block with the rows read so far. */
  onProgress?: (progress: { loaded: number; total?: number }) => void;
}

/** The options of the Excel writer that `exportAs('xlsx')` passes on. The same names as the React grid's `exportAs`. */
export interface ElementXlsxOptions<T> {
  /** XLSX: write the header and rows as an Excel table. */
  table?: XlsxExportOptions<T>['table'];
  /** XLSX: how the sheet prints: orientation, paper, fit, margins, headers and footers. */
  pageSetup?: XlsxExportOptions<T>['pageSetup'];
  /** XLSX: protect the sheet. The cells of editable columns stay unlocked. */
  protect?: XlsxExportOptions<T>['protect'];
  /** XLSX and CSV: lines to write under a row, in the columns from the second. */
  detailRows?: XlsxExportOptions<T>['detailRows'];
  /** XLSX: put a picture in cells that hold a `data:image` URL, or what the function returns. */
  images?: XlsxExportOptions<T>['images'];
  /** XLSX: make links of text that starts with `http://`, `https://` or `mailto:`, or of what the function returns. */
  hyperlinks?: XlsxExportOptions<T>['hyperlinks'];
  /** XLSX: merge the cells that `colSpan` and `rowSpan` cover, and write the element's `cellMerges`. Default false. */
  mergeCells?: boolean;
  /** XLSX: write the element's `cellNotes` as Excel notes. Default false. */
  notes?: boolean;
  groupHeaders?: boolean;
  columnOutline?: boolean;
  freezeColumns?: number;
  prependRows?: XlsxExportOptions<T>['prependRows'];
  appendRows?: XlsxExportOptions<T>['appendRows'];
  sheetName?: string;
  /** PDF: layout and style options, as `PdfExportOptions`. They win over the same names given beside them. */
  pdf?: PdfExportOptions<T>;
}

/** What `exportAs` takes. */
export type ElementExportOptions<T> = ElementExportShape<T> & ElementServerExport & ElementXlsxOptions<T> & { filename?: string };

/** The formats `exportAs` writes. */
export type ElementExportFormat = 'csv' | 'json' | 'jsonl' | 'xlsx' | 'xml2003' | 'arrow' | 'parquet' | 'pdf';

/** What `onBeforeExport` and `onAfterExport` are told. */
export type ElementExportEvent<T> = ExportEvent<ElementExportShape<T> & { filename?: string }>;

export interface ExportHooks<T> {
  onBeforeExport?: (event: ElementExportEvent<T>) => boolean | void;
  onAfterExport?: (event: ElementExportEvent<T>) => void;
}

/** What these exports read from the element. */
export interface ExportMoreHost<T extends Record<string, unknown>> {
  /** The element, which holds the hooks, the engine and the options of the import */
  el: ExportHooks<T> & HTMLElement & { gridEngine: GridEngine<T>; fileImport: boolean | GridImportOptions<T>; localeText?: Partial<Record<string, string>> };
  shaped(format: ExportKind, shape: ElementExportShape<T>): { rows: GridRow<T>[]; columns: ColumnDef<T>[] };
  /** Shows a short notice and announces it */
  notify(text: string): void;
}

type Options<T> = ElementExportShape<T>;
type Data = Record<string, unknown>;

const rtl = (host: { el: HTMLElement }): boolean => getComputedStyle(host.el).direction === 'rtl';

function download(bytes: BlobPart, type: string, name: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function emit(host: { el: HTMLElement }, name: string, detail: Record<string, unknown>): void {
  host.el.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}

const TYPES: Record<ElementExportFormat, string> = {
  csv: 'text/csv;charset=utf-8',
  json: 'application/json',
  jsonl: 'application/x-ndjson',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xml2003: 'application/xml;charset=utf-8',
  arrow: 'application/vnd.apache.arrow.file',
  parquet: 'application/vnd.apache.parquet',
  pdf: 'application/pdf',
};
const EXTENSION: Record<ElementExportFormat, string> = { csv: 'csv', json: 'json', jsonl: 'jsonl', xlsx: 'xlsx', xml2003: 'xml', arrow: 'arrow', parquet: 'parquet', pdf: 'pdf' };

/** The rows and columns an export holds, shaped. `base` stands in for the rows of the grid, as the rows fetched from a server do. */
function shapedFrom<T extends Record<string, unknown>>(host: ExportMoreHost<T>, format: ExportKind, options: Options<T>, base?: GridRow<T>[]) {
  const state = host.el.gridEngine.getState();
  const kept = state.processedRows;
  if (base) state.processedRows = base;
  try {
    return host.shaped(format, options);
  } finally {
    state.processedRows = kept;
  }
}

/** One format as text or bytes, for the methods of the element. */
export async function write<T extends Record<string, unknown>>(host: ExportMoreHost<T>, format: ElementExportFormat, options: Options<T> = {}, base?: GridRow<T>[]): Promise<string | Uint8Array> {
  const { rows, columns } = shapedFrom(host, format, options, base);
  if (format === 'jsonl') return (await textPart.load()).exportToJSONL(rows, columns);
  if (format === 'csv' || format === 'json') {
    const text = await textPart.load();
    return format === 'csv' ? text.exportToCSV(rows, columns, { formatted: true, ...(options as CsvExportOptions) }) : text.exportToJSON(rows, columns, options as JsonExportOptions);
  }
  const w = await exportPart.load();
  if (format === 'arrow') return w.exportToArrowBytes(rows, columns, options as ArrowExportOptions);
  if (format === 'parquet') return w.exportToParquetBytes(rows, columns, options as ParquetExportOptions);
  if (format === 'xml2003') return w.exportToExcelXml(rows, columns, { ...(options as ExcelXmlOptions), sheetName: (options as ExcelXmlOptions).sheetName ?? 'CobaltGrid' });
  if (format === 'xlsx') {
    const x = options as XlsxExportOptions<T> & { mergeCells?: boolean; notes?: boolean | readonly CellNote[] };
    const el = host.el as unknown as { cellMerges?: CellMerge[]; cellNotes?: CellNote[] };
    // The hand-made merges and the cell notes are the element's, so a flag takes them from it
    const notes = x.notes === true ? (el.cellNotes?.length ? el.cellNotes : undefined) : x.notes || undefined;
    return w.exportToXlsxBytes(rows, columns, { ...x, ...(x.mergeCells && el.cellMerges?.length ? { merges: el.cellMerges } : {}), notes, sheetName: x.sheetName ?? 'CobaltGrid' });
  }
  const pdf = { ...(options as PdfExportOptions<T>), ...(options as { pdf?: PdfExportOptions<T> }).pdf };
  return w.exportToPdfBytes(rows, columns, { ...pdf, title: pdf.title ?? 'Cobalt Grid Report', pageSize: pdf.pageSize ?? w.pdfPageSizeForLocale(host.el.gridEngine.getFormat().locale) });
}

/** Writes a file on a worker or in chunks, so the page keeps moving. */
export async function inBackground<T extends Record<string, unknown>>(
  host: ExportMoreHost<T>,
  options: Partial<BackgroundExportOptions> & { format: BackgroundExportOptions['format'] } & ElementExportShape<T>
): Promise<BackgroundExportResult> {
  const { rows, columns } = host.shaped(options.format, options);
  const w = await exportPart.load();
  return w.exportInBackground(rows, columns, options as BackgroundExportOptions);
}

/** Pressing an export button, for any format: the options, the hooks and the download. */
export async function exportAs<T extends Record<string, unknown>>(host: ExportMoreHost<T>, format: ElementExportFormat, options: ElementExportOptions<T> = {}): Promise<void> {
  const filename = options.filename ?? 'cobalt-grid';
  const { onBeforeExport, onAfterExport } = host.el;
  const t = createTranslator(host.el.localeText);
  const engine = host.el.gridEngine;
  const fromServer = options.allFromServer === true && (options.rows ?? 'all') === 'all' && engine.getState().serverSide.enabled;
  let fetched: ServerFetchResult<T> | undefined;
  let event: ElementExportEvent<T>;
  if (fromServer) {
    // The fetch can be big, so the app is asked before it, with the rows loaded so far
    const loaded = host.shaped(format, options);
    event = { format, filename, options, rowCount: loaded.rows.length, columnCount: loaded.columns.length };
    if (onBeforeExport?.(event) === false) return;
    host.notify(t('exportFetching'));
    try {
      fetched = await engine.fetchServerRows({ maxRows: options.maxRows, signal: options.signal, onProgress: options.onProgress });
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) host.notify(`${t('loadError')}: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    const all = shapedFrom(host, format, options, fetched.rows);
    event = { ...event, rowCount: all.rows.length, columnCount: all.columns.length };
  } else {
    const { rows, columns } = host.shaped(format, options);
    event = { format, filename, options, rowCount: rows.length, columnCount: columns.length };
    if (onBeforeExport?.(event) === false) return;
  }
  const content = await write(host, format, format === 'pdf' ? ({ rtl: rtl(host), ...options } as Options<T>) : options, fetched?.rows);
  download(typeof content === 'string' ? content : (content.buffer as ArrayBuffer), TYPES[format], `${filename}.${EXTENSION[format]}`);
  emit(host, 'cobalt-export', typeof content === 'string' ? { format, content } : { format, byteLength: content.length });
  // Server rows that did not come are not in the file
  if (fetched && !fetched.complete) host.notify(t('exportCutServer', { n: fetched.rows.length.toLocaleString() }));
  onAfterExport?.(event);
}

const PRINT_STYLE =
  'body{font:12px/1.4 system-ui,sans-serif;color:#000;margin:16px}h1{font-size:16px;margin:0 0 12px}' +
  'table{border-collapse:collapse;width:100%}th,td{border:1px solid #888;padding:3px 6px;text-align:start;vertical-align:top}' +
  'th{background:#eee}thead{display:table-header-group}tr{break-inside:avoid}@page{margin:12mm}';

/** Opens the browser's print dialog for the rows and columns of the grid, from a hidden frame. */
export async function print<T extends Record<string, unknown>>(host: ExportMoreHost<T>, options: ElementExportShape<T> & { title?: string } = {}): Promise<void> {
  const text = await textPart.load();
  const { rows, columns } = host.shaped('print', options);
  const title = options.title ?? 'Grid export';
  const event: ElementExportEvent<T> = { format: 'print', filename: title, options, rowCount: rows.length, columnCount: columns.length };
  const { onBeforeExport, onAfterExport } = host.el;
  if (onBeforeExport?.(event) === false) return;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;inset-inline-end:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  const remove = (): void => frame.remove();
  frame.addEventListener('load', () => {
    const win = frame.contentWindow;
    if (!win) return remove();
    win.addEventListener('afterprint', remove);
    win.focus();
    win.print();
    setTimeout(remove, 60000);
  });
  frame.srcdoc =
    `<!DOCTYPE html><html dir="${rtl(host) ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
    `<style>${PRINT_STYLE}</style></head><body><h1>${escapeHtml(title)}</h1>${text.exportToHTML(rows, columns)}</body></html>`;
  document.body.appendChild(frame);
  onAfterExport?.(event);
}

/** Reads a file into the rows, in one undo step. Raises `cobalt-import`. */
export async function importFile<T extends Record<string, unknown>>(host: ExportMoreHost<T>, file: Blob, options: GridImportOptions<T> = {}): Promise<GridImportResult<T>> {
  const { importFileInto } = await import('@cobalt-grid/core/internal/import-file');
  const current: ImportHost<T> = { engine: host.el.gridEngine, state: () => host.el.gridEngine.getState(), props: { onImport: (result) => emit(host, 'cobalt-import', { ...result }) } };
  return importFileInto({ current }, file, options);
}

/** The options `fileImport` holds */
const importOptions = <T extends Record<string, unknown>>(host: ExportMoreHost<T>): GridImportOptions<T> => (typeof host.el.fileImport === 'object' ? host.el.fileImport : {});

/** Imports a dropped file and tells the person how it went. */
async function importDropped<T extends Record<string, unknown>>(host: ExportMoreHost<T>, file: File, options: GridImportOptions<T>): Promise<void> {
  const t = createTranslator(host.el.localeText);
  const { notify } = host;
  try {
    const result = await importFile(host, file, options);
    notify(
      result.cancelled
        ? t('importCancelled')
        : t('importDone', { n: result.imported.toLocaleString() }) + (result.skipped > 0 ? ` ${t('importSkipped', { n: result.skipped.toLocaleString() })}` : '')
    );
  } catch (e) {
    notify(`${t('importFailed')}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

const stops = new WeakMap<object, () => void>();

/**
 * Takes a file dropped on the element and imports it, while `fileImport` is set. The element has the class
 * `cg-file-over` while a file is over it. Call it again when `fileImport` changes.
 */
export function watchDrops<T extends Record<string, unknown>>(host: ExportMoreHost<T>): void {
  const target = host.el;
  stops.get(target)?.();
  stops.delete(target);
  if (!target.fileImport) return;
  const hasFile = (e: DragEvent): boolean => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
  const over = (e: DragEvent): void => {
    if (!hasFile(e)) return;
    e.preventDefault();
    target.classList.add('cg-file-over');
  };
  const leave = (e: DragEvent): void => {
    if (!(e.relatedTarget instanceof Node) || !target.contains(e.relatedTarget)) target.classList.remove('cg-file-over');
  };
  const drop = (e: DragEvent): void => {
    if (!hasFile(e)) return;
    e.preventDefault();
    target.classList.remove('cg-file-over');
    const file = e.dataTransfer?.files?.[0];
    if (file) void importDropped(host, file, importOptions(host));
  };
  const listeners = [['dragenter', over], ['dragover', over], ['dragleave', leave], ['drop', drop]] as const;
  for (const [name, fn] of listeners) target.addEventListener(name, fn as EventListener);
  stops.set(target, () => {
    for (const [name, fn] of listeners) target.removeEventListener(name, fn as EventListener);
    target.classList.remove('cg-file-over');
  });
}

/** Stops listening for dropped files on an element */
export function unwatchDrops(target: object): void {
  stops.get(target)?.();
  stops.delete(target);
}

/** The methods of the element, by name. Each takes the host first. */
export const api = {
  exportJSONL: (h: ExportMoreHost<Data>, o: Options<Data>) => write(h, 'jsonl', o),
  exportArrow: (h: ExportMoreHost<Data>, o: Options<Data>) => write(h, 'arrow', o),
  exportParquet: (h: ExportMoreHost<Data>, o: Options<Data>) => write(h, 'parquet', o),
  exportXML2003: (h: ExportMoreHost<Data>, o: Options<Data>) => write(h, 'xml2003', o),
  exportXLSX: (h: ExportMoreHost<Data>, o: Options<Data>) => write(h, 'xlsx', o),
  exportPDF: (h: ExportMoreHost<Data>, o: Options<Data>) => write(h, 'pdf', o),
  exportInBackground: inBackground,
  exportAs,
  print,
  importFile: (h: ExportMoreHost<Data>, file: Blob, o?: GridImportOptions<Data>) => importFile(h, file, { ...importOptions(h), ...o }),
};
