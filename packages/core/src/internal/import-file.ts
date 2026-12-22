import { coercePastedValue, isUnreadableEntry } from '../spreadsheet-coerce.js';
import { validateCellValue } from '../spreadsheet-engine.js';
import type { ColumnDef, GridRow, GridState, RowTransaction, RowTransactionResult } from '../types.js';
import { importFromCSV, type ImportWarning } from '../text-io.js';
import { importFromXlsx, type XlsxImportSheet } from '../io-engine.js';
import type { CellFormat } from '../cell-format.js';
import { setFieldValue } from '../field-path.js';

// Reads a file into a grid's rows. Shared by the React grid and the element, and loaded on the first import.

export type ImportFormat = 'csv' | 'tsv' | 'json' | 'xlsx' | 'xls' | 'xlsb';

/** What a reader for `.xls` or `.xlsb` files gives. It is what `importFromXls` and `importFromXlsb` resolve with. */
export interface ImportedWorkbook {
  sheets: Array<{ name: string; headers: string[]; rows: Record<string, unknown>[] }>;
  warnings: ImportWarning[];
}

/** Settings for reading a file into a grid, for `api.importFile` and the `fileImport` prop. */
export interface GridImportOptions<T = Record<string, unknown>> {
  /** The file's name, for a `Blob` that has none. The extension picks the format. */
  name?: string;
  /** Default from the file name, then from the first bytes of the file. */
  format?: ImportFormat;
  /** `'append'`, the default, adds the rows after those the grid has. `'replace'` removes them first, in the same undo step. A record whose row id is already in the grid updates that row. */
  mode?: 'append' | 'replace';
  /** Spreadsheet files: the sheet to read, by name or index. Default the first. */
  sheet?: string | number;
  /** The first row holds column names. They are matched to a column's `key` or `title`, ignoring case. Default true. Without it, columns are filled in the order they are shown. */
  headerRow?: boolean;
  /** CSV: the delimiter, or `'auto'`. Default `'auto'`. */
  delimiter?: string;
  /**
   * Readers for the formats the grid does not carry. Pass `importFromXls` and `importFromXlsb` from
   * `@cobalt-grid/core/legacy-excel` to read those files. Without one, such a file is refused.
   */
  readers?: Partial<Record<'xls' | 'xlsb', (bytes: Uint8Array) => Promise<ImportedWorkbook>>>;
  /**
   * Changes a record before it is checked. Gets the values by column key, after they are read as the column's type,
   * and returns the record to use. Return `null` to leave the record out. A function that throws leaves its record out
   * with a warning.
   */
  mapRecord?: (record: Record<string, unknown>, info: { index: number; fileName: string }) => Record<string, unknown> | null | undefined;
  /**
   * Checks a record after the column validators have. Return text to refuse the record with that message. Gets
   * the rows' data as it will be added.
   */
  validate?: (data: T, info: { index: number; fileName: string }) => string | null | undefined | void;
  /**
   * What to do with a record that a column validator, a number or date column that cannot read its text, or `validate`
   * refused. `'skip'`, the default, leaves it out. `'keep'` adds it and only warns. `'cancel'` adds nothing.
   */
  invalid?: 'skip' | 'keep' | 'cancel';
  /** Called with the rows about to be added. Return `false` to add nothing. */
  onBeforeImport?: (params: { fileName: string; rows: T[]; skipped: number; warnings: ImportWarning[] }) => boolean | void;
}

/** What an import did. */
export interface GridImportResult<T = Record<string, unknown>> {
  fileName: string;
  /** The sheet read, for a spreadsheet file. */
  sheet?: string;
  /** Rows added. */
  imported: number;
  /** Records left out: refused by a check, or dropped by `mapRecord`. */
  skipped: number;
  /** What was changed or left out. `row` counts lines of data from 1, the header being row 1. */
  warnings: ImportWarning[];
  /** The data of the rows added. */
  rows: T[];
  /** True when `invalid: 'cancel'` or `onBeforeImport` stopped the import, so nothing was added. */
  cancelled: boolean;
}

/** What an import reads from the grid. */
export interface ImportHost<T> {
  engine: { applyTransaction(tx: RowTransaction<T>): RowTransactionResult<T> };
  state: () => GridState<T>;
  props: { onImport?: (result: GridImportResult<T>) => void };
}

const EXTENSIONS: Record<string, ImportFormat> = { csv: 'csv', txt: 'csv', tsv: 'tsv', tab: 'tsv', json: 'json', xlsx: 'xlsx', xlsm: 'xlsx', xls: 'xls', xlsb: 'xlsb' };

/** The format from the name, else from the bytes. */
function formatOf(name: string, bytes: Uint8Array): ImportFormat {
  const byName = EXTENSIONS[/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? ''];
  if (byName) return byName;
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) return 'xls';
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'xlsx';
  const first = new TextDecoder().decode(bytes.subarray(0, 64)).replace(/^\uFEFF/, '').trimStart()[0];
  return first === '[' || first === '{' ? 'json' : 'csv';
}

const normal = (s: string): string => s.trim().toLowerCase();

/** The bytes of a file. A browser that has no `Blob.arrayBuffer` reads them with a `FileReader`. */
function readBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => fail(reader.error ?? new Error('The file could not be read'));
    reader.readAsArrayBuffer(file);
  });
}

async function readFile<T>(file: Blob, options: GridImportOptions<T>, fileName: string) {
  const bytes = await readBytes(file);
  const format = options.format ?? formatOf(fileName, bytes);
  const headerRow = options.headerRow !== false;
  const text = (): string => {
    // UTF-16 text carries a byte order mark, and the decoder takes it off
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    return new TextDecoder().decode(bytes);
  };
  if (format === 'csv' || format === 'tsv') {
    const out = importFromCSV(text(), { delimiter: options.delimiter ?? (format === 'tsv' ? '\t' : 'auto'), hasHeaders: headerRow });
    return { headers: out.headers, records: out.records as Record<string, unknown>[], warnings: out.warnings };
  }
  if (format === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text());
    } catch {
      throw new Error('The file is not valid JSON');
    }
    if (!Array.isArray(parsed)) throw new Error('The JSON file must hold an array of records');
    const records = parsed.filter((r): r is Record<string, unknown> => r !== null && typeof r === 'object' && !Array.isArray(r));
    const headers = new Set<string>();
    for (const r of records) for (const k of Object.keys(r)) headers.add(k);
    return { headers: [...headers], records, warnings: [] as ImportWarning[] };
  }
  const workbook =
    format === 'xlsx'
      ? await importFromXlsx(bytes, { headerRow, sheet: options.sheet ?? 0 })
      : await (options.readers?.[format] ?? (() => Promise.reject(new Error(`Reading ${format === 'xls' ? '.xls' : '.xlsb'} files needs a reader. Pass importFrom${format === 'xls' ? 'Xls' : 'Xlsb'} from the legacy-excel entry of the core package as readers.${format}`))))(bytes);
  const pick = options.sheet ?? 0;
  const sheet = format === 'xlsx' ? workbook.sheets[0] : workbook.sheets.find((s, i) => (typeof pick === 'number' ? i === pick : normal(s.name) === normal(pick))) ?? workbook.sheets[0];
  if (!sheet) throw new Error('The file has no sheet to read');
  const look = (sheet as Partial<XlsxImportSheet>).look;
  // The records leave blank rows out, so each is matched to its row in the file
  const lines = look ? (sheet as XlsxImportSheet).matrix.flatMap((r, i) => (i >= (sheet as XlsxImportSheet).firstDataRow && r.some((v) => v !== null) ? [i] : [])) : [];
  return { headers: sheet.headers, records: sheet.rows, warnings: workbook.warnings, sheet: sheet.name, formatAt: look && ((record: number, col: number) => look.at(lines[record], col)) };
}

/** Reads the file, changes and checks its records, and adds them to the grid in one undo step. */
export async function importFileInto<T>(host: { current: ImportHost<T> }, file: Blob, options: GridImportOptions<T> = {}): Promise<GridImportResult<T>> {
  const first = host.current.state();
  if (first.readOnly) throw new Error('The grid is read only');
  if (first.serverSide.enabled) throw new Error('A grid that gets its rows from a server cannot import a file');
  const fileName = options.name ?? (file as File).name ?? '';
  const read = await readFile(file, options, fileName);
  // The grid may have changed while the file was read
  const { engine, state, props } = host.current;
  const s = state();
  const warnings: ImportWarning[] = [...read.warnings];
  const columns = s.columns.filter((c: ColumnDef<T>) => c.dataType !== 'actions' && c.dataType !== 'button' && !c.valueGetter && c.exportable !== false);
  // Which column each header fills. Without a header row, the columns that are shown, in order.
  const byName = new Map<string, ColumnDef<T>>();
  for (const c of columns) {
    byName.set(normal(c.key), c);
    if (!byName.has(normal(c.title))) byName.set(normal(c.title), c);
  }
  for (const c of columns) byName.set(normal(c.key), c);
  const shown = s.visibleColumns.filter((c) => columns.includes(c));
  const target = read.headers.map((h, i) => (options.headerRow === false ? shown[i] : byName.get(normal(h))));
  const unmatched = read.headers.filter((_, i) => !target[i]);
  if (!target.some(Boolean)) throw new Error('No column of the file matches a column of the grid');
  for (const h of unmatched) if (options.headerRow !== false) warnings.push({ message: `Column "${h}" is not in the grid and was left out` });
  const invalid = options.invalid ?? 'skip';
  const rows: T[] = [];
  const formats = new Map<T, Record<string, CellFormat>>();
  let skipped = 0;
  let refused = false;
  read.records.forEach((record, index) => {
    const line = index + 2;
    let values: Record<string, unknown> = {};
    const fake = (data: unknown): GridRow<T> => ({ id: `import-${index}`, data: data as T });
    const own = fake(record);
    read.headers.forEach((h, i) => {
      const col = target[i];
      if (!col) return;
      let v = record[h];
      if (v === null || v === undefined || v === '') return;
      if (typeof v === 'string') {
        let parsed: unknown;
        try {
          parsed = col.valueParser ? col.valueParser(v, own, col) : undefined;
        } catch (e) {
          warnings.push({ row: line, message: `${col.title}: the value parser failed (${e instanceof Error ? e.message : String(e)}), so the value was read as typed` });
        }
        v = parsed !== undefined ? parsed : coercePastedValue(v, col);
      }
      values[col.key] = v;
    });
    if (options.mapRecord) {
      try {
        const mapped = options.mapRecord(values, { index, fileName });
        if (!mapped) {
          skipped++;
          return;
        }
        values = mapped;
      } catch (e) {
        skipped++;
        warnings.push({ row: line, message: `The record was left out: ${e instanceof Error ? e.message : String(e)}` });
        return;
      }
    }
    let data = {} as T;
    for (const col of columns) if (Object.hasOwn(values, col.key)) data = setFieldValue(data, col.field ?? col.key, values[col.key]);
    const problems: string[] = [];
    const row = fake(data);
    for (const col of columns) {
      if (!Object.hasOwn(values, col.key)) continue;
      const v = values[col.key];
      if (isUnreadableEntry(v, col)) problems.push(`${col.title}: could not read "${String(v)}" as ${col.dataType}`);
      const res = validateCellValue(v, row, col);
      if (!res.valid && res.severity !== 'warning') problems.push(`${col.title}: ${res.message ?? ''}`);
      else if (!res.valid) warnings.push({ row: line, message: `${col.title}: ${res.message ?? ''}` });
    }
    if (options.validate) {
      try {
        const msg = options.validate(data, { index, fileName });
        if (msg) problems.push(msg);
      } catch (e) {
        problems.push(e instanceof Error ? e.message : String(e));
      }
    }
    if (problems.length > 0) {
      for (const message of problems) warnings.push({ row: line, message });
      if (invalid !== 'keep') {
        skipped++;
        refused = true;
        return;
      }
    }
    rows.push(data);
    const formatAt = 'formatAt' in read ? read.formatAt : undefined;
    if (formatAt) {
      const own: Record<string, CellFormat> = {};
      target.forEach((col, i) => {
        const f = col && formatAt(index, i);
        if (f) own[col.key] = f;
      });
      if (Object.keys(own).length > 0) formats.set(data, own);
    }
  });
  const result: GridImportResult<T> = { fileName, sheet: read.sheet, imported: 0, skipped, warnings, rows, cancelled: false };
  if ((refused && invalid === 'cancel') || options.onBeforeImport?.({ fileName, rows, skipped, warnings }) === false) {
    result.cancelled = true;
    result.rows = [];
    props.onImport?.(result);
    return result;
  }
  if (options.mode === 'replace' && rows.length === 0) {
    // Replacing with nothing would empty the grid, and a file with no usable record is more likely a mistake
    warnings.push({ message: 'The file has no record to import, so the rows were kept' });
    result.cancelled = true;
    props.onImport?.(result);
    return result;
  }
  const remove = options.mode === 'replace' ? s.rawRows.map((r) => r.id) : undefined;
  engine.applyTransaction({ add: rows, remove, upsert: true, formats, source: 'import' });
  result.imported = rows.length;
  props.onImport?.(result);
  return result;
}

