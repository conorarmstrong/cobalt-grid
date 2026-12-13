// Writing a file without freezing the page. The work runs in a Web Worker the app supplies. Without one,
// or when the worker cannot be used, CSV, JSON Lines and XLSX are written in chunks on the main thread,
// with a pause between chunks so the page can draw, and the other formats are written in one block.
import { formatCellValue, getCellValue } from './data-pipeline.js';
import { exportToArrowBytes } from './arrow-export.js';
import { exportToParquetBytes } from './parquet-export.js';
import { exportToPdfBytes } from './pdf-export.js';
import { exportToXlsxBytes, exportToXlsxStream } from './io-engine.js';
import { cellText, dataColumns } from './rich-types.js';
import { exportToCSV, exportToJSON, exportToJSONL } from './text-writers.js';
import type { ColumnDef, GridRow } from './types.js';

export type BackgroundExportFormat = 'csv' | 'json' | 'jsonl' | 'xlsx' | 'pdf' | 'arrow' | 'parquet';

export interface ExportProgress {
  /** `prepare` copies the rows for the worker. `write` makes the file. `done` is sent once, at the end. */
  phase: 'prepare' | 'write' | 'done';
  /** Rows handled so far */
  done: number;
  /** Rows to handle */
  total: number;
}

export interface BackgroundExportOptions {
  format: BackgroundExportFormat;
  /**
   * Options for the writer of the format: `CsvExportOptions`, `JsonExportOptions` (JSON), `XlsxExportOptions`,
   * `PdfExportOptions`, `ArrowExportOptions` or `ParquetExportOptions`. A worker can only be given options that
   * are plain data, so an option that holds a function, such as `pageLabel`, makes the export run on the main thread.
   */
  writer?: Record<string, unknown>;
  /** Called as the work moves on. */
  onProgress?: (progress: ExportProgress) => void;
  /** Stops the export. The promise rejects with an `AbortError`. */
  signal?: AbortSignal;
  /**
   * A worker running `@cobalt-grid/core/export-worker`, or a function that makes one. A worker made by the
   * function is stopped when the export ends. Left out, the export runs on the main thread.
   */
  worker?: Worker | (() => Worker);
  /** Rows written before the main thread pauses. Default 5000. */
  chunkSize?: number;
}

export interface BackgroundExportResult {
  bytes: Uint8Array;
  mimeType: string;
  /** The file extension without the dot */
  extension: string;
  /** True when a worker wrote the file */
  worker: boolean;
}

const FORMATS: Record<BackgroundExportFormat, { mimeType: string; extension: string }> = {
  csv: { mimeType: 'text/csv;charset=utf-8', extension: 'csv' },
  json: { mimeType: 'application/json', extension: 'json' },
  jsonl: { mimeType: 'application/x-ndjson', extension: 'jsonl' },
  xlsx: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' },
  pdf: { mimeType: 'application/pdf', extension: 'pdf' },
  arrow: { mimeType: 'application/vnd.apache.arrow.file', extension: 'arrow' },
  parquet: { mimeType: 'application/vnd.apache.parquet', extension: 'parquet' },
};

/** What goes to the worker: columns and rows made of plain data. */
export interface PlainTable {
  columns: Array<Record<string, unknown>>;
  rows: Array<Record<string, unknown>>;
}

const NUMERIC = new Set(['number', 'currency', 'percent', 'progress', 'rating', 'bigint']);
const ROW_FIELDS = ['id', 'kind', 'depth', 'groupKey', 'groupField', 'groupValue', 'groupChildCount', 'total'] as const;

function abortError(): Error {
  const e = new Error('The export was stopped');
  e.name = 'AbortError';
  return e;
}

const pause = () => new Promise<void>((done) => setTimeout(done));

function hasFunction(value: unknown, depth = 0): boolean {
  if (typeof value === 'function') return true;
  if (depth > 4 || value === null || typeof value !== 'object' || value instanceof Date) return false;
  return Object.values(value as object).some((v) => hasFunction(v, depth + 1));
}

/**
 * Copies rows and columns into plain data a worker can receive. With `text`, each value is the text of the
 * cell as the grid shows it, which is what a PDF and a formatted CSV hold. Without it, values stay as they are.
 */
export function toPlainTable<T>(rows: GridRow<T>[], columns: ColumnDef<T>[], text: boolean, onProgress?: (done: number) => void): PlainTable {
  const cols = dataColumns(columns);
  const outCols = cols.map((c) => ({
    key: c.key,
    title: c.title,
    width: c.width,
    wrapText: c.wrapText,
    // The text is already made, so the worker must not format it again. Alignment is kept.
    align: c.align ?? (text && NUMERIC.has(c.dataType ?? '') ? 'right' : undefined),
    dataType: text || c.dataType === 'masked' ? undefined : c.dataType,
  }));
  const outRows = rows.map((row, i) => {
    const data: Record<string, unknown> = {};
    for (const col of cols) {
      const raw = row.data == null && !col.valueGetter ? undefined : getCellValue(row, col);
      data[col.key] = text ? formatCellValue(raw, row, col) : col.dataType === 'masked' ? cellText(raw, col) : raw;
    }
    const plain: Record<string, unknown> = { data };
    for (const f of ROW_FIELDS) if (row[f] !== undefined) plain[f] = row[f];
    if (i % 2000 === 1999) onProgress?.(i + 1);
    return plain;
  });
  return { columns: outCols, rows: outRows };
}

function fromPlainTable(table: PlainTable): { rows: GridRow[]; columns: ColumnDef[] } {
  return { rows: table.rows as unknown as GridRow[], columns: table.columns as unknown as ColumnDef[] };
}

/** Writes a file from rows and columns. Used by the worker, and by the main thread when it does not chunk. */
export function writeFile(
  format: BackgroundExportFormat,
  rows: GridRow[],
  columns: ColumnDef[],
  writer: Record<string, unknown> = {},
  onProgress?: (done: number, total: number) => void
): Uint8Array {
  const text = (s: string) => new TextEncoder().encode(s);
  const withProgress = { ...writer, onProgress };
  switch (format) {
    case 'csv':
      return text(exportToCSV(rows, columns, writer));
    case 'json':
      return text(exportToJSON(rows, columns, writer));
    case 'jsonl':
      return text(exportToJSONL(rows, columns));
    case 'xlsx':
      return exportToXlsxBytes(rows, columns, writer);
    case 'pdf':
      return exportToPdfBytes(rows, columns, withProgress);
    case 'arrow':
      return exportToArrowBytes(rows, columns, withProgress);
    default:
      return exportToParquetBytes(rows, columns, withProgress);
  }
}

/** CSV and JSON Lines in pieces, and XLSX as a stream, with a pause between them. */
async function writeInChunks<T>(
  format: BackgroundExportFormat,
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: BackgroundExportOptions,
  report: (p: ExportProgress) => void
): Promise<Uint8Array | null> {
  const total = rows.length;
  const size = Math.max(1, Math.floor(options.chunkSize ?? 5000));
  const writer = options.writer ?? {};
  const check = () => {
    if (options.signal?.aborted) throw abortError();
  };
  if (format === 'csv' || format === 'jsonl') {
    const pieces: string[] = [];
    for (let from = 0; from < total || from === 0; from += size) {
      check();
      const chunk = rows.slice(from, from + size);
      if (format === 'jsonl') pieces.push(exportToJSONL(chunk, columns));
      else {
        const first = from === 0;
        const base = writer as { includeHeaders?: boolean; bom?: boolean; groupHeaders?: boolean };
        const part = exportToCSV(chunk, columns, {
          ...writer,
          includeHeaders: first ? base.includeHeaders : false,
          bom: first ? base.bom : false,
          groupHeaders: first ? base.groupHeaders : false,
        });
        // A first chunk with no rows is the header alone, and a later chunk with no rows is empty
        if (first || part !== '') pieces.push(part);
      }
      report({ phase: 'write', done: Math.min(total, from + size), total });
      if (from + size < total) await pause();
      if (total === 0) break;
    }
    return new TextEncoder().encode(format === 'csv' ? pieces.join('\r\n') : pieces.join(''));
  }
  if (format === 'xlsx') {
    // The writer reads the rows once, as it needs them, so the count of rows it has read is the progress
    let read = 0;
    const counted = (function* () {
      for (const row of rows) {
        read++;
        yield row;
      }
    })();
    const chunks: Uint8Array[] = [];
    let n = 0;
    for await (const chunk of exportToXlsxStream(counted, columns, writer)) {
      check();
      chunks.push(chunk);
      if (++n % 16 === 0) {
        report({ phase: 'write', done: read, total });
        await pause();
      }
    }
    let length = 0;
    for (const c of chunks) length += c.length;
    const out = new Uint8Array(length);
    let at = 0;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
  return null;
}

/**
 * Writes a file with progress, off the main thread when the app gives a worker. The worker is the module
 * `@cobalt-grid/core/export-worker`. Rows are copied to it as plain data first, so cells made by a
 * `valueGetter` or `valueFormatter` are worked out on the main thread, in chunks. Without a worker, or when it
 * fails to start or to receive the data, the file is written on the main thread: CSV, JSON Lines and XLSX in
 * chunks with a pause between them, and the other formats in one block, with progress from the writers that
 * report it. A worker file loses what cannot be copied: XLSX styles, notes, merges and formulas.
 */
export async function exportInBackground<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: BackgroundExportOptions
): Promise<BackgroundExportResult> {
  const format = options.format;
  const meta = FORMATS[format];
  if (!meta) throw new Error(`exportInBackground: unknown format ${String(format)}`);
  const total = rows.length;
  const report = (p: ExportProgress) => options.onProgress?.(p);
  if (options.signal?.aborted) throw abortError();
  const result = (bytes: Uint8Array, worker: boolean): BackgroundExportResult => {
    report({ phase: 'done', done: total, total });
    return { bytes, ...meta, worker };
  };

  if (options.worker && !hasFunction(options.writer)) {
    const owned = typeof options.worker === 'function';
    let worker: Worker | null = null;
    try {
      worker = typeof options.worker === 'function' ? options.worker() : options.worker;
      const text = format === 'pdf' || (format === 'csv' && (options.writer as { formatted?: boolean } | undefined)?.formatted === true);
      report({ phase: 'prepare', done: 0, total });
      const table = toPlainTable(rows, columns, text, (done) => report({ phase: 'prepare', done, total }));
      const bytes = await runInWorker(worker, format, table, options.writer ?? {}, options.signal, (p) => report(p));
      return result(bytes, true);
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') throw e;
      // The worker could not start or could not take the data: write the file here instead
    } finally {
      if (owned) worker?.terminate();
    }
  }

  const cols = dataColumns(columns);
  const chunked = await writeInChunks(format, rows, cols, options, report);
  if (chunked) return result(chunked, false);
  report({ phase: 'write', done: 0, total });
  await pause();
  const bytes = writeFile(format, rows as unknown as GridRow[], cols as unknown as ColumnDef[], options.writer, (done, all) => report({ phase: 'write', done, total: all }));
  if (options.signal?.aborted) throw abortError();
  return result(bytes, false);
}

let nextJob = 1;

function runInWorker(
  worker: Worker,
  format: BackgroundExportFormat,
  table: PlainTable,
  writer: Record<string, unknown>,
  signal: AbortSignal | undefined,
  report: (p: ExportProgress) => void
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const job = nextJob++;
    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    const onMessage = (event: MessageEvent) => {
      const m = event.data as { job: number; type: string; done?: number; total?: number; bytes?: Uint8Array; message?: string };
      if (!m || m.job !== job) return;
      if (m.type === 'progress') report({ phase: 'write', done: m.done ?? 0, total: m.total ?? 0 });
      else if (m.type === 'done') {
        cleanup();
        resolve(m.bytes as Uint8Array);
      } else if (m.type === 'error') {
        cleanup();
        reject(new Error(m.message));
      }
    };
    const onError = (event: ErrorEvent) => {
      cleanup();
      reject(new Error(event.message || 'The export worker failed'));
    };
    const onAbort = () => {
      cleanup();
      reject(abortError());
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    signal?.addEventListener('abort', onAbort);
    try {
      worker.postMessage({ job, format, table, writer });
    } catch (e) {
      cleanup();
      reject(e);
    }
  });
}

/** Handles one request to the export worker. Not public: `export-worker.ts` calls it. */
export function runWorkerJob(
  data: { job: number; format: BackgroundExportFormat; table: PlainTable; writer: Record<string, unknown> },
  post: (message: object, transfer?: Transferable[]) => void
): void {
  try {
    const { rows, columns } = fromPlainTable(data.table);
    const bytes = writeFile(data.format, rows, columns, data.writer, (done, total) => post({ job: data.job, type: 'progress', done, total }));
    post({ job: data.job, type: 'done', bytes }, [bytes.buffer]);
  } catch (e) {
    post({ job: data.job, type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
}
