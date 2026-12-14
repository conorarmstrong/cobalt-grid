import { getCellValue, labelTotalRows, type CellMerge, type CellNote, type ServerFetchResult, type ColumnDef, type GridRow, type GridState } from '@cobalt-grid/core';
import { exportPart, formulasPart, textPart } from '@cobalt-grid/core/internal';
import { chooseExport, type ExportEventParams, type ExportOptions } from './exportSelection.js';
import type { NoticeAction } from './notice.js';
import type { Translate } from './locale.js';
import type { UseCobaltGridResult } from '../../hooks/useCobaltGrid.js';
import type { ExportFormat } from '../CobaltGrid.js';

// Writes the files of an export. A part that loads on the first export.

/** What an export reads from the grid. The grid sets it on each draw. */
export interface ExportHost<T> {
  engine: UseCobaltGridResult<T>['engine'];
  state: () => GridState<T>;
  props: {
    onBeforeExport?: (params: ExportEventParams) => boolean | void;
    onAfterExport?: (params: ExportEventParams) => void;
  };
  t: Translate;
  showNotice: (text: string, action?: NoticeAction) => void;
  dismissNotice: () => void;
  prepareRowsForExport: UseCobaltGridResult<T>['prepareRowsForExport'];
  valuesForExport: UseCobaltGridResult<T>['valuesForExport'];
  /** False when the grid has formulas turned off */
  formulas: boolean;
  /** True once the formula engine is there */
  formulaEngine: boolean;
  /** The hand-made merges, which an XLSX export writes when it asks for `mergeCells` */
  mergedCells: readonly CellMerge[];
  /** The cell notes, which an XLSX export writes when it asks for `notes` */
  cellNotes: readonly CellNote[];
  exportAllFromServer: boolean | undefined;
  /** A chunked file is being written */
  streaming: { current: boolean };
  /** Server rows are being fetched for an export */
  fetching: { current: boolean };
  /** The grid lays out right to left, which a PDF follows */
  rtl: boolean;
}

/** An XLSX export with more rows than this is written in chunks, when it asks for nothing the chunked writer leaves out. */
const STREAM_XLSX_ROWS = 50_000;
/** True when `options` asks for something that only the one-piece XLSX writer honours. */
function needsOnePieceXlsx(options: ExportOptions): boolean {
  const on = (v: unknown) => v === true || typeof v === 'function';
  const some = (v: unknown) => Array.isArray(v) && v.length > 0;
  return (
    on(options.mergeCells) ||
    on(options.notes) ||
    on(options.hyperlinks) ||
    on(options.images) ||
    !!options.table ||
    !!options.protect ||
    !!options.pageSetup ||
    typeof options.detailRows === 'function' ||
    on(options.groupHeaders) ||
    on(options.columnOutline) ||
    (typeof options.freezeColumns === 'number' && options.freezeColumns > 0) ||
    some(options.prependRows) ||
    some(options.appendRows)
  );
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The CSV and JSON writers, once `textPart` has loaded */
function texts() {
  return textPart.get() as NonNullable<ReturnType<typeof textPart.get>>;
}

/** The Excel and PDF writers, once `exportPart` has loaded */
function writers() {
  return exportPart.get() as NonNullable<ReturnType<typeof exportPart.get>>;
}

function holdsFormula<T>(state: GridState<T>): boolean {
  return state.processedRows.some(
    (row) =>
      row?.data != null &&
      state.visibleColumns.some((col) => {
        if (col.formulas === false) return false;
        const v = row.formulas?.[col.key] ?? getCellValue(row, col);
        return typeof v === 'string' && v.startsWith('=');
      })
  );
}

/**
 * Loads the writers it needs, fetches server rows when asked, then writes the file. Reads `host` again
 * after each wait, so the file is made with what the grid has then.
 */
export async function exportAs<T>(host: { current: ExportHost<T> }, format: ExportFormat, options: ExportOptions): Promise<void> {
  const { engine, showNotice, dismissNotice, t } = host.current;
  // The rows of a filter or sort that has not been applied yet are not the rows to export
  if (engine.isLoadingParts() || engine.getPartError()) {
    try {
      await engine.ready();
    } catch {
      showNotice(t('loadFailed'));
      return;
    }
  }
  const loads: Promise<unknown>[] = [];
  const columnar = format === 'arrow' || format === 'parquet';
  if ((format === 'xlsx' || format === 'xml2003' || format === 'pdf' || columnar || options.background) && !exportPart.get()) loads.push(exportPart.load());
  if ((format === 'csv' || format === 'json' || format === 'jsonl') && !textPart.get()) loads.push(textPart.load());
  // A CSV holds the results of formulas, so it needs them worked out. So does a processCell, which is given them.
  if ((format === 'csv' || options.processCell) && host.current.formulas && !host.current.formulaEngine && holdsFormula(host.current.state())) {
    loads.push(formulasPart.load());
  }
  if (loads.length > 0) {
    try {
      await Promise.all(loads);
      // The grid has drawn again by now, with its formulas worked out
      await new Promise((done) => setTimeout(done));
    } catch {
      showNotice(t('loadFailed'));
      return;
    }
  }
  let fetched: ServerFetchResult<T> | undefined;
  if (host.current.state().serverSide.enabled && (options.rows ?? 'all') === 'all' && (options.allFromServer ?? host.current.exportAllFromServer)) {
    const fetching = host.current.fetching;
    if (fetching.current) return;
    // The fetch can be big, so the app is asked before it, with the rows loaded so far
    const chosen = chooseExport(host.current.state(), options);
    if (host.current.props.onBeforeExport?.({ format, filename: options.filename ?? 'grid-export', options, rowCount: chosen.rows.length, columnCount: chosen.columns.length }) === false) return;
    fetching.current = true;
    showNotice(t('exportFetching'));
    let failed = false;
    try {
      fetched = await engine.fetchServerRows({ maxRows: options.maxRows, signal: options.signal, onProgress: options.onProgress });
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        failed = true;
        showNotice(`${t('loadError')}: ${err instanceof Error ? err.message : String(err)}`);
      }
      return;
    } finally {
      fetching.current = false;
      // The fetching notice goes on success and on abort, and an error notice stays
      if (!failed) dismissNotice();
    }
  }
  exportNow(host.current, format, options, fetched);
}

function exportNow<T>(host: ExportHost<T>, format: ExportFormat, options: ExportOptions, fetched?: ServerFetchResult<T>): void {
  const { engine, props, t, showNotice, prepareRowsForExport, valuesForExport, streaming } = host;
  // A chunked file is still being written, so a second export waits for the user to ask again
  if (streaming.current) return;
  const s = host.state();
  const chosen = chooseExport(s, options);
  const rows = fetched ? fetched.rows : chosen.rows;
  let cols: ColumnDef<T>[] = chosen.columns;
  const base = options.filename ?? 'grid-export';
  const cut: string[] = [];
  // The pinned grand total is part of a CSV or XLSX file that holds every row, as the first or last row
  const grand = (options.rows ?? 'all') === 'all' ? s.pinnedTopRows.concat(s.pinnedBottomRows).find((r) => r.total === 'grand') : undefined;
  const grandRow = grand && (format === 'csv' || format === 'xlsx' || format === 'xml2003') ? { ...grand, kind: 'group' as const } : undefined;
  // skipRow runs first, so the A1 references in formulas are worked out for the rows that are in the file
  let input = rows;
  let keepGrand = true;
  if (options.skipRow) {
    const all = grandRow ? (grand!.kind === 'pinned-top' ? [grandRow, ...rows] : [...rows, grandRow]) : rows;
    const kept = (exportPart.get() ?? textPart.get())!.shapeExport(all, cols, { skipRow: options.skipRow }, format).rows;
    keepGrand = !grandRow || kept.includes(grandRow);
    input = grandRow ? kept.filter((r) => r !== grandRow) : kept;
  }
  // A CSV holds values, so formulas go out as what they compute. They are read before they become A1 text.
  const body = format === 'csv' || format === 'xml2003' || format === 'arrow' || format === 'parquet' || (format === 'xlsx' && options.detailRows) ? valuesForExport(input, cols) : prepareRowsForExport(input, cols);
  const withGrand: GridRow<T>[] =
    grandRow && keepGrand
      ? grand!.kind === 'pinned-top'
        ? [grandRow, ...body]
        : [...body, grandRow]
      : body;
  let sheetRows = labelTotalRows(withGrand, cols);
  // processCell is given what a formula computes. A cell it leaves as it is stays a formula in XLSX.
  const userCell = options.processCell;
  let shape: { processCell?: ExportOptions['processCell'] } | undefined;
  if (userCell || options.skipRow) {
    const computed = userCell && format !== 'csv' ? new Map(valuesForExport(input, cols).map((r) => [r.id, r])) : undefined;
    shape = {
      processCell: userCell
        ? (p) => {
            const evaluated = computed?.get(p.row.id);
            const shown = evaluated ? getCellValue(evaluated, p.column) : p.value;
            const out = userCell({ ...p, value: shown });
            return Object.is(out, shown) ? p.value : out;
          }
        : undefined,
    };
  }
  const started = (exportPart.get() ?? textPart.get())!.startExport(format, options, sheetRows, cols, base, props, shape);
  if (!started) return;
  sheetRows = started.rows;
  cols = started.columns;
  // Server rows that are not loaded are not in the file
  if (fetched) {
    if (!fetched.complete) cut.push(t('exportCutServer', { n: rows.length.toLocaleString() }));
  } else if (s.serverSide.enabled && (options.rows ?? 'all') === 'all' && (rows.length < s.filteredRowCount || s.serverSide.moreRows)) {
    cut.push(t('exportLoadedOnly', { n: rows.length.toLocaleString(), total: s.filteredRowCount.toLocaleString() + (s.serverSide.moreRows ? '+' : '') }));
  }
  const pdfOptions = () => ({
    title: t('exportTitle'),
    pageSize: writers().pdfPageSizeForLocale(engine.getFormat().locale),
    pageLabel: (page: number, pages: number) => t('pdfPage', { page, pages }),
    truncatedLabel: (shown: number, total: number) => t('pdfTruncated', { shown, total }),
    rtl: host.rtl,
    ...options.pdf,
  });
  if (options.background && !(format === 'xlsx' && needsOnePieceXlsx(options))) {
    const bg = options.background === true ? {} : options.background;
    const xlsxWriter = { sheetName: t('exportSheetName'), formulas: host.formulas ? ('safe' as const) : ('none' as const), ...options };
    // A worker cannot be given functions, so the page labels become text with tokens and the XLSX report of cut cells is left out
    const pdfWriter = bg.worker ? { ...pdfOptions(), pageLabel: undefined, truncatedLabel: undefined, footer: { centre: t('pdfPage', { page: '{page}', pages: '{pages}' }) }, ...options.pdf } : pdfOptions();
    const writer: Record<string, unknown> =
      format === 'csv' ? { formatted: true, bom: true, groupHeaders: options.groupHeaders }
      : format === 'xlsx' ? { ...xlsxWriter, onTruncate: bg.worker ? undefined : (info: { rowsDropped: number; cellsTruncated: number }) => {
          if (info.rowsDropped > 0) cut.push(t('exportCutRows', { n: info.rowsDropped.toLocaleString() }));
          if (info.cellsTruncated > 0) cut.push(t('exportCutCells', { n: info.cellsTruncated.toLocaleString() }));
        } }
      : format === 'pdf' ? pdfWriter
      : {};
    streaming.current = true;
    void (async () => {
      const result = await writers().exportInBackground(sheetRows, cols, {
        format: format as 'csv' | 'json' | 'jsonl' | 'xlsx' | 'pdf' | 'arrow' | 'parquet',
        writer,
        worker: bg.worker,
        chunkSize: bg.chunkSize,
        signal: options.signal,
        onProgress: options.onWriteProgress,
      });
      downloadBlob(new Blob([result.bytes.buffer as ArrayBuffer], { type: result.mimeType }), `${base}.${result.extension}`);
      started.finish();
      if (cut.length > 0) showNotice(cut.join(' '));
    })()
      .catch((e: unknown) => {
        if (!(e instanceof Error && e.name === 'AbortError')) showNotice(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        streaming.current = false;
      });
    return;
  }
  if (format === 'csv') {
    downloadBlob(new Blob([texts().exportToCSV(sheetRows, cols, { formatted: true, bom: true, groupHeaders: options.groupHeaders, detailRows: options.detailRows })], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
  } else if (format === 'json') {
    downloadBlob(new Blob([texts().exportToJSON(sheetRows, cols)], { type: 'application/json' }), `${base}.json`);
  } else if (format === 'jsonl') {
    downloadBlob(new Blob([texts().exportToJSONL(sheetRows, cols)], { type: 'application/x-ndjson' }), `${base}.jsonl`);
  } else if (format === 'arrow') {
    downloadBlob(new Blob([writers().exportToArrowBytes(sheetRows, cols).buffer as ArrayBuffer], { type: 'application/vnd.apache.arrow.file' }), `${base}.arrow`);
  } else if (format === 'parquet') {
    downloadBlob(new Blob([writers().exportToParquetBytes(sheetRows, cols).buffer as ArrayBuffer], { type: 'application/vnd.apache.parquet' }), `${base}.parquet`);
  } else if (format === 'xml2003') {
    const xml = writers().exportToExcelXml(sheetRows, cols, { sheetName: t('exportSheetName'), prependRows: options.prependRows, appendRows: options.appendRows });
    downloadBlob(new Blob([xml], { type: 'application/xml;charset=utf-8' }), `${base}.xml`);
  } else if (format === 'xlsx') {
    const xlsxOptions = {
      sheetName: t('exportSheetName'),
      formulas: host.formulas ? ('safe' as const) : ('none' as const),
      ...options,
      ...(options.mergeCells && host.mergedCells.length > 0 ? { merges: host.mergedCells } : {}),
      notes: options.notes && host.cellNotes.length > 0 ? host.cellNotes : undefined,
      onTruncate: (info: { rowsDropped: number; cellsTruncated: number }) => {
        if (info.rowsDropped > 0) cut.push(t('exportCutRows', { n: info.rowsDropped.toLocaleString() }));
        if (info.cellsTruncated > 0) cut.push(t('exportCutCells', { n: info.cellsTruncated.toLocaleString() }));
      },
    };
    const xlsxType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (sheetRows.length > STREAM_XLSX_ROWS && !needsOnePieceXlsx(options)) {
      // Past this size the sheet is written in chunks, so it never exists as one string
      let outline = 0;
      for (const r of sheetRows) outline = Math.max(outline, Math.min(7, r.depth ?? 0));
      const chunks: Uint8Array[] = [];
      streaming.current = true;
      void (async () => {
        let n = 0;
        for await (const chunk of writers().exportToXlsxStream(sheetRows, cols, { ...xlsxOptions, maxOutlineLevel: outline })) {
          chunks.push(chunk);
          // Let the page draw now and then
          if (++n % 16 === 0) await new Promise((done) => setTimeout(done));
        }
        downloadBlob(new Blob(chunks as BlobPart[], { type: xlsxType }), `${base}.xlsx`);
        started.finish();
        if (cut.length > 0) showNotice(cut.join(' '));
      })()
        .catch((e: unknown) => showNotice(e instanceof Error ? e.message : String(e)))
        .finally(() => {
          streaming.current = false;
        });
      return;
    }
    const bytes = writers().exportToXlsxBytes(sheetRows, cols, xlsxOptions);
    downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: xlsxType }), `${base}.xlsx`);
  } else {
    const bytes = writers().exportToPdfBytes(sheetRows, cols, pdfOptions());
    downloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }), `${base}.pdf`);
  }
  started.finish();
  if (cut.length > 0) showNotice(cut.join(' '));
}
