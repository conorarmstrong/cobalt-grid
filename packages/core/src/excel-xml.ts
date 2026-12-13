import { toWallClockMs } from './dates.js';
import { assertOptionsObject } from './internal/options-guard.js';
import { cellText, dataColumns, readDateTime } from './rich-types.js';
import { ISO_DATE_RE, parseIsoText } from './text-io.js';
import { groupLabel, isSkippedRow, safeCellValue } from './text-writers.js';
import type { ExportExtraCell } from './export-shaping.js';
import type { ColumnDef, GridRow } from './types.js';

// The older Excel XML format, "XML Spreadsheet 2003". Excel 2003 and later open it, and so do other programs.

export interface ExcelXmlSheetOptions {
  /** Bold header with a fill. Default true. */
  headerStyle?: boolean;
  /** Freeze the header row. Default true. */
  freezeHeader?: boolean;
  /** Write column widths from `ColumnDef.width`. Default true. */
  columnWidths?: boolean;
  /** Lines of text above the header, one array per row. Default none. */
  prependRows?: ExportExtraCell[][];
  /** Lines of text below the data, one array per row. Default none. */
  appendRows?: ExportExtraCell[][];
}

export interface ExcelXmlOptions extends ExcelXmlSheetOptions {
  /** Default `CobaltGrid`. */
  sheetName?: string;
}

export interface ExcelXmlSheet<T = Record<string, unknown>> extends ExcelXmlSheetOptions {
  name: string;
  rows: GridRow<T>[];
  columns: ColumnDef<T>[];
}

const MAX_CELL_CHARS = 32767;
// eslint-disable-next-line no-control-regex -- XML 1.0 has no place for these
const BAD_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g;
const esc = (s: string): string =>
  s.replace(BAD_XML, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    const base = (raw.replace(/[:\\/?*[\]]/g, '_').replace(/^'+|'+$/g, '').trim() || `Sheet${i + 1}`).slice(0, 31);
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) {
      const suffix = ` (${n})`;
      name = base.slice(0, 31 - suffix.length) + suffix;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

const stamp = (ms: number): string => new Date(ms).toISOString().slice(0, 23);

function cell(value: unknown, col: ColumnDef<unknown>, style = ''): string {
  const open = `<Cell${style}>`;
  if (value === null || value === undefined || value === '') return style ? `<Cell${style}/>` : '<Cell/>';
  let v = value;
  if (col.dataType === 'datetime') {
    const ms = readDateTime(v);
    if (ms !== null) return `<Cell ss:StyleID="dt"><Data ss:Type="DateTime">${stamp(ms)}</Data></Cell>`;
  } else if (col.dataType === 'date' && typeof v === 'string' && ISO_DATE_RE.test(v.trim())) {
    const d = parseIsoText(v.trim());
    if (!Number.isNaN(d.getTime())) v = d;
  } else if (col.dataType === 'tags' || col.dataType === 'masked' || col.dataType === 'object' || col.dataType === 'bigint') {
    v = cellText(v, col);
  }
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return open + '</Cell>';
    const ms = toWallClockMs(v) as number;
    return `<Cell ss:StyleID="${ms % 86400000 === 0 ? 'd' : 'dt'}"><Data ss:Type="DateTime">${stamp(ms)}</Data></Cell>`;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return `${open}<Data ss:Type="Number">${v}</Data></Cell>`;
  if (typeof v === 'boolean') return `${open}<Data ss:Type="Boolean">${v ? 1 : 0}</Data></Cell>`;
  return `${open}<Data ss:Type="String">${esc(String(v).slice(0, MAX_CELL_CHARS))}</Data></Cell>`;
}

const extraRow = (cells: ExportExtraCell[]): string =>
  `<Row>${cells.map((c) => cell(c, {} as ColumnDef<unknown>)).join('')}</Row>`;

function worksheet<T>(sheet: ExcelXmlSheet<T>, name: string): string {
  const columns = dataColumns(sheet.columns);
  const head = (sheet.headerStyle ?? true) ? ' ss:StyleID="h"' : '';
  const top = sheet.prependRows ?? [];
  const out: string[] = [];
  if (columns.length > 0 && (sheet.columnWidths ?? true)) {
    for (const c of columns) out.push(`<Column ss:AutoFitWidth="0" ss:Width="${Math.round(((c.width ?? Math.max(10, c.title.length + 4) * 7) * 3) / 4)}"/>`);
  }
  for (const cells of top) out.push(extraRow(cells));
  out.push(`<Row>${columns.map((c) => `<Cell${head}><Data ss:Type="String">${esc(c.title.slice(0, MAX_CELL_CHARS))}</Data></Cell>`).join('')}</Row>`);
  for (const row of sheet.rows) {
    if (isSkippedRow(row)) continue;
    const group = row.kind === 'group';
    out.push(
      `<Row>${columns
        .map((c, i) => (group ? (i === 0 ? cell(groupLabel(row), c as ColumnDef<unknown>, ' ss:StyleID="b"') : '<Cell/>') : cell(safeCellValue(row, c), c as ColumnDef<unknown>)))
        .join('')}</Row>`
    );
  }
  for (const cells of sheet.appendRows ?? []) out.push(extraRow(cells));
  const frozen = (sheet.freezeHeader ?? true) && columns.length > 0 ? top.length + 1 : 0;
  const options = frozen
    ? `<WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>${frozen}</SplitHorizontal><TopRowBottomPane>${frozen}</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>`
    : '';
  return `<Worksheet ss:Name="${esc(name)}"><Table>${out.join('')}</Table>${options}</Worksheet>`;
}

/**
 * Writes sheets as an Excel 2003 XML Spreadsheet. A formula is written as the text it holds, so pass rows
 * whose formulas are worked out. Dates are written as dates and numbers as numbers.
 */
export function exportWorkbookToExcelXml<T = Record<string, unknown>>(sheets: ExcelXmlSheet<T>[]): string {
  const list = sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [], columns: [] }];
  const names = sheetNames(list.map((s) => s.name));
  return (
    `<?xml version="1.0"?>\n<?mso-application progid="Excel.Sheet"?>\n` +
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
    `<Styles><Style ss:ID="h"><Font ss:Bold="1"/><Interior ss:Color="#E8EEF7" ss:Pattern="Solid"/></Style>` +
    `<Style ss:ID="b"><Font ss:Bold="1"/></Style>` +
    `<Style ss:ID="d"><NumberFormat ss:Format="yyyy\\-mm\\-dd"/></Style>` +
    `<Style ss:ID="dt"><NumberFormat ss:Format="yyyy\\-mm\\-dd\\ hh:mm:ss"/></Style></Styles>` +
    list.map((s, i) => worksheet(s as ExcelXmlSheet<unknown>, names[i])).join('') +
    `</Workbook>`
  );
}

/** One sheet as an Excel 2003 XML Spreadsheet. `options.sheetName` names it, `CobaltGrid` by default. */
export function exportToExcelXml<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: ExcelXmlOptions = {}
): string {
  assertOptionsObject(options, 'exportToExcelXml(rows, columns, { sheetName, ... })');
  return exportWorkbookToExcelXml([{ ...options, name: options.sheetName ?? 'CobaltGrid', rows, columns }]);
}
