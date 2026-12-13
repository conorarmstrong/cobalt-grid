import { getCellValue } from './data-pipeline.js';
import { toWallClockMs, plainText } from './dates.js';
import { computeAggregation } from './aggregation.js';
import { withPivotDateColumns } from './pivot-dates.js';
import { filterPivotRows, type PivotAggregate } from './pivot-view.js';
import { ZipStreamWriter } from './zip-writer.js';
import type { AggregationFnName, ColumnDef, GridRow, PivotConfig } from './types.js';

// A native Excel pivot table: a data sheet, a pivot cache over it and a pivot table definition, so
// Excel opens a pivot it can refresh and change. The pivot sheet also holds the values the pivot
// shows, for viewers that do not build pivots.

export interface XlsxPivotOptions {
  /** Name of the sheet that holds the records. Default `Data`. */
  dataSheetName?: string;
  /** Name of the sheet that holds the pivot. Default `Pivot`. */
  pivotSheetName?: string;
  /** Name of the pivot table. Default `PivotTable1`. */
  pivotName?: string;
  /**
   * The pivot as the grid shows it, for the values on the Pivot sheet: `engine.getPivotColumns()` and
   * the pivot rows of `engine.getState().processedRows`. Without it the Pivot sheet holds only the
   * report filters until Excel refreshes the pivot.
   */
  table?: { columns: ColumnDef<never>[]; rows: GridRow<never>[] };
  /** When the workbook was made. Default now. */
  created?: Date;
}

export interface XlsxPivotExport {
  bytes: Uint8Array;
  /** What the file does not carry over from the pivot, in plain words */
  warnings: string[];
}

/** Column letters: 0 is A, 26 is AA */
function colIndexToLetter(n: number): string {
  let out = '';
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) out = String.fromCharCode(65 + ((i - 1) % 26)) + out;
  return out;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

function esc(text: string): string {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    // Characters XML 1.0 does not allow are dropped
    if (c < 0x20 && c !== 9 && c !== 10 && c !== 13) continue;
    if ((c >= 0xd800 && c <= 0xdfff) || c === 0xfffe || c === 0xffff) continue;
    out += ch;
  }
  return out.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** An Excel sheet name: no more than 31 characters, none of `: \ / ? * [ ]`, not blank */
function sheetName(name: string, fallback: string): string {
  const cleaned = name.replace(/[:\\/?*[\]]/g, ' ').trim().replace(/^'+|'+$/g, '').slice(0, 31).trim();
  return cleaned === '' ? fallback : cleaned;
}

const SUBTOTAL: Partial<Record<AggregationFnName, string>> = {
  sum: 'sum',
  avg: 'average',
  min: 'min',
  max: 'max',
  count: 'count',
  stdDev: 'stdDev',
  variance: 'var',
};
const SUBTOTAL_NAME: Record<string, string> = {
  sum: 'Sum',
  average: 'Average',
  min: 'Min',
  max: 'Max',
  count: 'Count',
  stdDev: 'StdDev',
  var: 'Var',
};

type Kind = 'string' | 'number' | 'date';
type Cell = string | number | null;

interface Field {
  name: string;
  kind: Kind;
  /** Per record: text, a number, or milliseconds for a date. Null is blank. */
  cells: Cell[];
  blank: boolean;
  axis: boolean;
  /** Shared items, when the field is listed */
  items: Array<string | number> | null;
  index: Map<string | number, number>;
}

const serial = (ms: number): number => ms / 86400000 + 25569;
const isoDateTime = (ms: number): string => new Date(ms).toISOString().slice(0, 19);

function readField<T>(col: ColumnDef<T>, name: string, records: GridRow<T>[]): Field {
  const raw = records.map((r) => getCellValue(r, col));
  const blank = (v: unknown) => v === null || v === undefined || v === '';
  const present = raw.filter((v) => !blank(v));
  let kind: Kind = 'string';
  if (present.length > 0) {
    if (present.every((v) => typeof v === 'number' && Number.isFinite(v))) kind = 'number';
    else if ((col.dataType === 'date' || col.dataType === 'datetime' || present.every((v) => v instanceof Date)) && present.every((v) => toWallClockMs(v) !== null)) kind = 'date';
  }
  const cells: Cell[] = raw.map((v) => {
    if (blank(v)) return null;
    if (kind === 'number') return v as number;
    if (kind === 'date') return toWallClockMs(v);
    return plainText(v);
  });
  return { name, kind, cells, blank: cells.some((c) => c === null), axis: false, items: null, index: new Map() };
}

const cacheNumber = (n: number): string => String(Number(n.toPrecision(15)));

function sharedItemsXml(f: Field): string {
  const nums = f.cells.filter((c): c is number => typeof c === 'number');
  const count = f.items ? ` count="${f.items.length + (f.blank ? 1 : 0)}"` : '';
  const itemXml = f.items
    ? f.items.map((v) => (f.kind === 'string' ? `<s v="${esc(String(v))}"/>` : f.kind === 'date' ? `<d v="${isoDateTime(v as number)}"/>` : `<n v="${cacheNumber(v as number)}"/>`)).join('') + (f.blank ? '<m/>' : '')
    : '';
  let attrs: string;
  if (f.kind === 'string') attrs = `${f.blank ? ' containsBlank="1"' : ''}${count}`;
  else if (nums.length === 0) attrs = ` containsString="0" containsBlank="1"${count}`;
  else if (f.kind === 'number') {
    const whole = nums.every((n) => Number.isInteger(n));
    attrs = `${f.blank ? '' : ' containsSemiMixedTypes="0"'} containsString="0"${f.blank ? ' containsBlank="1"' : ''} containsNumber="1"${whole ? ' containsInteger="1"' : ''} minValue="${cacheNumber(Math.min(...nums))}" maxValue="${cacheNumber(Math.max(...nums))}"${count}`;
  } else {
    attrs = `${f.blank ? '' : ' containsSemiMixedTypes="0"'} containsNonDate="0" containsDate="1" containsString="0"${f.blank ? ' containsBlank="1"' : ''} minDate="${isoDateTime(Math.min(...nums))}" maxDate="${isoDateTime(Math.max(...nums))}"${count}`;
  }
  return itemXml ? `<sharedItems${attrs}>${itemXml}</sharedItems>` : `<sharedItems${attrs}/>`;
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'variant' });

/** Writes the data sheet: a header row and one row for each record */
function dataSheetXml(fields: Field[], count: number): string {
  const rows: string[] = [];
  const head = fields.map((f, c) => `<c r="${colIndexToLetter(c)}1" t="inlineStr"><is><t>${esc(f.name)}</t></is></c>`).join('');
  rows.push(`<row r="1">${head}</row>`);
  for (let r = 0; r < count; r++) {
    let cells = '';
    fields.forEach((f, c) => {
      const v = f.cells[r];
      if (v === null) return;
      const ref = `${colIndexToLetter(c)}${r + 2}`;
      if (f.kind === 'number') cells += `<c r="${ref}"><v>${cacheNumber(v as number)}</v></c>`;
      else if (f.kind === 'date') cells += `<c r="${ref}" s="1"><v>${cacheNumber(serial(v as number))}</v></c>`;
      else cells += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
    });
    rows.push(`<row r="${r + 2}">${cells}</row>`);
  }
  const last = `${colIndexToLetter(Math.max(0, fields.length - 1))}${count + 1}`;
  return `${XML}<worksheet xmlns="${MAIN}"><dimension ref="A1:${last}"/><sheetData>${rows.join('')}</sheetData></worksheet>`;
}

/**
 * Writes an `.xlsx` with a data sheet and a native Excel pivot table over it. `rows` are the records
 * and `columns` their columns. The pivot's own `filters` are applied to the records written, because
 * Excel cannot hold a top N or a total test; the other settings become the pivot table's.
 *
 * Excel is told to refresh the pivot when the file opens, so it builds the table itself. The pivot
 * sheet also holds the values the pivot shows, for a viewer that does not.
 */
export function exportPivotToXlsx<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  pivot: PivotConfig,
  options: XlsxPivotOptions = {}
): XlsxPivotExport {
  const warnings: string[] = [];
  if (!pivot.valueColumns.length) throw new Error('exportPivotToXlsx needs at least one value column');
  const all = withPivotDateColumns(columns, pivot);
  const records = filterPivotRows(rows, all, pivot, computeAggregation as PivotAggregate).filter((r) => r.kind === undefined || r.kind === 'data');

  // The fields of the cache: the columns, and the date parts the pivot uses. Hidden columns are kept, since the pivot may use them.
  const used = new Set<string>([...pivot.rowGroupColumns, ...pivot.pivotColumns, ...(pivot.filterColumns ?? []), ...pivot.valueColumns.map((v) => v.colKey)]);
  const cols = all.filter((c) => !c.key.startsWith('pivot::') && (columns.includes(c) || used.has(c.key)));
  if (cols.length === 0) throw new Error('exportPivotToXlsx needs columns');
  const seen = new Set<string>();
  const nameOf = (c: ColumnDef<T>): string => {
    let name = (c.title || c.key).replace(/[\r\n]+/g, ' ').trim() || c.key;
    const base = name;
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    seen.add(name.toLowerCase());
    return name;
  };
  const fields = cols.map((c) => readField(c, nameOf(c), records));
  const at = new Map(cols.map((c, i) => [c.key, i] as const));

  const rowFields = pivot.rowGroupColumns.map((k) => at.get(k)).filter((i): i is number => i !== undefined);
  // A field is on one axis only
  const colFields = pivot.pivotColumns.map((k) => at.get(k)).filter((i): i is number => i !== undefined && !rowFields.includes(i));
  const pageFields = (pivot.filterColumns ?? []).map((k) => at.get(k)).filter((i): i is number => i !== undefined && !rowFields.includes(i) && !colFields.includes(i));
  const axisOf = new Map<number, 'axisRow' | 'axisCol' | 'axisPage'>();
  for (const i of rowFields) axisOf.set(i, 'axisRow');
  for (const i of colFields) if (!axisOf.has(i)) axisOf.set(i, 'axisCol');
  for (const i of pageFields) if (!axisOf.has(i)) axisOf.set(i, 'axisPage');
  for (const i of axisOf.keys()) fields[i].axis = true;
  for (const f of fields) {
    if (f.kind !== 'string' && !f.axis) continue;
    const distinct = new Map<string | number, true>();
    for (const c of f.cells) if (c !== null) distinct.set(c, true);
    f.items = Array.from(distinct.keys());
    f.items.forEach((v, i) => f.index.set(v, i));
  }

  // Value fields Excel can total
  const datas: Array<{ field: number; subtotal: string; name: string }> = [];
  const dataNames = new Set(seen);
  for (const vc of pivot.valueColumns) {
    const sub = SUBTOTAL[vc.aggFunc];
    const field = at.get(vc.colKey);
    if (!sub || field === undefined) {
      warnings.push(`The value "${vc.label ?? vc.colKey}" uses ${vc.aggFunc}, which an Excel pivot cannot total, so it was left out.`);
      continue;
    }
    let name = vc.label ?? `${SUBTOTAL_NAME[sub]} of ${fields[field].name}`;
    for (let n = 2; dataNames.has(name.toLowerCase()); n++) name = `${vc.label ?? `${SUBTOTAL_NAME[sub]} of ${fields[field].name}`} (${n})`;
    dataNames.add(name.toLowerCase());
    datas.push({ field, subtotal: sub, name });
  }
  if (datas.length === 0) throw new Error('exportPivotToXlsx has no value column that an Excel pivot can total');

  if (pivot.grandTotalRow === 'top' || pivot.grandTotalColumn === 'left') warnings.push('Excel puts the grand total at the bottom and the right, so the position was not kept.');
  if (pivot.heatMap) warnings.push('The heat map was not carried over.');
  if (pivot.columnSubtotals) warnings.push('Column subtotals were not carried over.');
  if (pivot.processColumn) warnings.push('processColumn was not applied to the pivot table.');
  warnings.push('The pivot is refreshed when Excel opens the file, which builds its table. The file was not opened in Excel by this library.');

  const n = records.length;
  const dataName = sheetName(options.dataSheetName ?? 'Data', 'Data');
  let pivotName = sheetName(options.pivotSheetName ?? 'Pivot', 'Pivot');
  if (pivotName.toLowerCase() === dataName.toLowerCase()) pivotName = sheetName(`${pivotName} 2`, 'Pivot 2');
  const lastRef = `${colIndexToLetter(fields.length - 1)}${n + 1}`;

  // ----- the cache -----
  const made = options.created instanceof Date && !Number.isNaN(options.created.getTime()) ? options.created : new Date();
  const cacheFields = fields.map((f) => `<cacheField name="${esc(f.name)}" numFmtId="0">${sharedItemsXml(f)}</cacheField>`).join('');
  const cacheDef =
    `${XML}<pivotCacheDefinition xmlns="${MAIN}" xmlns:r="${REL}" r:id="rId1" refreshOnLoad="1" refreshedBy="Cobalt Grid" refreshedDate="${cacheNumber(serial(made.getTime()))}" createdVersion="6" refreshedVersion="6" minRefreshableVersion="3" recordCount="${n}">` +
    `<cacheSource type="worksheet"><worksheetSource ref="A1:${lastRef}" sheet="${esc(dataName)}"/></cacheSource>` +
    `<cacheFields count="${fields.length}">${cacheFields}</cacheFields></pivotCacheDefinition>`;
  const recs: string[] = [];
  for (let r = 0; r < n; r++) {
    let one = '';
    for (const f of fields) {
      const v = f.cells[r];
      if (v === null) one += f.items ? `<x v="${f.items.length}"/>` : '<m/>';
      else if (f.items) one += `<x v="${f.index.get(v)}"/>`;
      else one += f.kind === 'date' ? `<d v="${isoDateTime(v as number)}"/>` : `<n v="${cacheNumber(v as number)}"/>`;
    }
    recs.push(`<r>${one}</r>`);
  }
  const cacheRecords = `${XML}<pivotCacheRecords xmlns="${MAIN}" xmlns:r="${REL}" count="${n}">${recs.join('')}</pivotCacheRecords>`;

  // ----- what the pivot shows, written to the pivot sheet -----
  const table = (options.table ?? { columns: [], rows: [] }) as unknown as { columns: ColumnDef<T>[]; rows: GridRow<T>[] };
  const tcols = table.columns;
  const pageRows = pageFields.length > 0 ? pageFields.length + 1 : 0;
  const top = pageRows + 1;
  const sheetRows: string[] = [];
  const text = (ref: string, v: string) => `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  pageFields.forEach((fi, i) => sheetRows.push(`<row r="${i + 1}">${text(`A${i + 1}`, fields[fi].name)}${text(`B${i + 1}`, '(All)')}</row>`));
  const headRow = top;
  if (tcols.length > 0) sheetRows.push(`<row r="${headRow}">${tcols.map((c, i) => text(`${colIndexToLetter(i)}${headRow}`, c.title)).join('')}</row>`);
  table.rows.forEach((row, r) => {
    const rn = headRow + 1 + r;
    const cells = tcols
      .map((c, i) => {
        const v = getCellValue(row, c);
        const ref = `${colIndexToLetter(i)}${rn}`;
        if (v === null || v === undefined) return '';
        return typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}"><v>${cacheNumber(v)}</v></c>` : text(ref, plainText(v));
      })
      .join('');
    sheetRows.push(`<row r="${rn}">${cells}</row>`);
  });
  const lastPivotRow = headRow + table.rows.length;
  const pivotRef = `A${headRow}:${colIndexToLetter(Math.max(0, tcols.length - 1))}${Math.max(headRow, lastPivotRow)}`;
  const pivotSheet = `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><dimension ref="A1:${colIndexToLetter(Math.max(0, tcols.length - 1))}${Math.max(1, lastPivotRow)}"/><sheetData>${sheetRows.join('')}</sheetData></worksheet>`;

  // ----- the pivot table -----
  const layout = pivot.layout ?? 'tabular';
  const wantsSubtotals = pivot.rowSubtotals !== undefined || layout !== 'tabular';
  const sortedItems = (f: Field): number[] => {
    const idx = f.items!.map((_, i) => i);
    const dir = pivot.sortColumns === 'desc' && colFields.length > 0 && f === fields[colFields[0]] ? -1 : 1;
    idx.sort((a, b) => {
      const x = f.items![a];
      const y = f.items![b];
      return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y)));
    });
    return idx;
  };
  const dataFieldSet = new Set(datas.map((d) => d.field));
  const pivotFields = fields
    .map((f, i) => {
      const axis = axisOf.get(i);
      const isData = dataFieldSet.has(i);
      if (!axis) return `<pivotField${isData ? ' dataField="1"' : ''} showAll="0"/>`;
      // The last row field has nothing under it to subtotal
      const lastRow = axis === 'axisRow' && i === rowFields[rowFields.length - 1];
      const subtotals = axis === 'axisRow' && wantsSubtotals && !lastRow;
      const items = sortedItems(f).map((x) => `<item x="${x}"/>`).join('') + (f.blank ? `<item x="${f.items!.length}"/>` : '');
      const count = f.items!.length + (f.blank ? 1 : 0) + (subtotals || axis !== 'axisRow' ? 1 : 0);
      const defaultItem = subtotals || axis !== 'axisRow' ? '<item t="default"/>' : '';
      const attrs =
        `axis="${axis}"${isData ? ' dataField="1"' : ''}` +
        (axis === 'axisRow' && layout !== 'compact' ? ' compact="0"' : '') +
        (axis === 'axisRow' && layout === 'tabular' ? ' outline="0"' : '') +
        ' showAll="0"' +
        (axis === 'axisRow' && pivot.rowSubtotals === 'bottom' ? ' subtotalTop="0"' : '') +
        (axis === 'axisRow' && !subtotals ? ' defaultSubtotal="0"' : '');
      return `<pivotField ${attrs}><items count="${count}">${items}${defaultItem}</items></pivotField>`;
    })
    .join('');
  const several = datas.length > 1;
  const colFieldXml = [...colFields.map((i) => `<field x="${i}"/>`), ...(several ? ['<field x="-2"/>'] : [])];
  const dataXml = datas.map((d) => `<dataField name="${esc(d.name)}" fld="${d.field}"${d.subtotal === 'sum' ? '' : ` subtotal="${d.subtotal}"`} baseField="0" baseItem="0"/>`).join('');
  const hasCols = colFieldXml.length > 0;
  const outline = layout !== 'tabular' ? ' outline="1" outlineData="1"' : '';
  const compact = layout === 'compact' ? '' : ' compact="0" compactData="0"';
  const pt =
    `${XML}<pivotTableDefinition xmlns="${MAIN}" name="${esc(options.pivotName ?? 'PivotTable1')}" cacheId="1" applyNumberFormats="0" applyBorderFormats="0" applyFontFormats="0" applyPatternFormats="0" applyAlignmentFormats="0" applyWidthHeightFormats="1" dataCaption="Values" updatedVersion="6" minRefreshableVersion="3" useAutoFormatting="1" itemPrintTitles="1" createdVersion="6" indent="0"${outline}${compact} multipleFieldFilters="0"` +
    `${pivot.showRowTotals === false ? ' rowGrandTotals="0"' : ''}${pivot.showGrandTotal === false ? ' colGrandTotals="0"' : ''}>` +
    `<location ref="${pivotRef}" firstHeaderRow="${hasCols ? 1 : 0}" firstDataRow="${hasCols ? 2 : 1}" firstDataCol="${layout === 'compact' ? 1 : Math.max(1, rowFields.length)}"${pageFields.length > 0 ? ` rowPageCount="${pageFields.length}" colPageCount="1"` : ''}/>` +
    `<pivotFields count="${fields.length}">${pivotFields}</pivotFields>` +
    (rowFields.length > 0 ? `<rowFields count="${rowFields.length}">${rowFields.map((i) => `<field x="${i}"/>`).join('')}</rowFields>` : '') +
    (hasCols ? `<colFields count="${colFieldXml.length}">${colFieldXml.join('')}</colFields>` : '') +
    (pageFields.length > 0 ? `<pageFields count="${pageFields.length}">${pageFields.map((i) => `<pageField fld="${i}" hier="-1"/>`).join('')}</pageFields>` : '') +
    `<dataFields count="${datas.length}">${dataXml}</dataFields>` +
    `<pivotTableStyleInfo name="PivotStyleLight16" showRowHeaders="1" showColHeaders="1" showRowStripes="0" showColStripes="0" showLastColumn="1"/>` +
    `</pivotTableDefinition>`;

  // ----- the package -----
  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
  const rels = (...r: string[]) => `${XML}<Relationships xmlns="${PKG_REL}">${r.join('')}</Relationships>`;
  const iso = made.toISOString().replace(/\.\d+Z$/, 'Z');
  const files: Array<[string, string]> = [
    [
      '[Content_Types].xml',
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CT}.worksheet+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="${CT}.worksheet+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>` +
        `<Override PartName="/xl/pivotTables/pivotTable1.xml" ContentType="${CT}.pivotTable+xml"/>` +
        `<Override PartName="/xl/pivotCache/pivotCacheDefinition1.xml" ContentType="${CT}.pivotCacheDefinition+xml"/>` +
        `<Override PartName="/xl/pivotCache/pivotCacheRecords1.xml" ContentType="${CT}.pivotCacheRecords+xml"/>` +
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
        `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
        `</Types>`,
    ],
    [
      '_rels/.rels',
      rels(
        rel('rId1', 'officeDocument', 'xl/workbook.xml'),
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>`,
        rel('rId3', 'extended-properties', 'docProps/app.xml')
      ),
    ],
    [
      'docProps/core.xml',
      `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>Cobalt Grid</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`,
    ],
    ['docProps/app.xml', `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Cobalt Grid</Application></Properties>`],
    [
      'xl/workbook.xml',
      `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="17000"/></bookViews>` +
        `<sheets><sheet name="${esc(pivotName)}" sheetId="1" r:id="rId1"/><sheet name="${esc(dataName)}" sheetId="2" r:id="rId2"/></sheets>` +
        `<calcPr calcId="191029"/><pivotCaches><pivotCache cacheId="1" r:id="rId4"/></pivotCaches></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      rels(rel('rId1', 'worksheet', 'worksheets/sheet1.xml'), rel('rId2', 'worksheet', 'worksheets/sheet2.xml'), rel('rId3', 'styles', 'styles.xml'), rel('rId4', 'pivotCacheDefinition', 'pivotCache/pivotCacheDefinition1.xml')),
    ],
    [
      'xl/styles.xml',
      `${XML}<styleSheet xmlns="${MAIN}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    ],
    ['xl/worksheets/sheet1.xml', pivotSheet],
    ['xl/worksheets/_rels/sheet1.xml.rels', rels(rel('rId1', 'pivotTable', '../pivotTables/pivotTable1.xml'))],
    ['xl/worksheets/sheet2.xml', dataSheetXml(fields, n)],
    ['xl/pivotTables/pivotTable1.xml', pt],
    ['xl/pivotTables/_rels/pivotTable1.xml.rels', rels(rel('rId1', 'pivotCacheDefinition', '../pivotCache/pivotCacheDefinition1.xml'))],
    ['xl/pivotCache/pivotCacheDefinition1.xml', cacheDef],
    ['xl/pivotCache/_rels/pivotCacheDefinition1.xml.rels', rels(rel('rId1', 'pivotCacheRecords', 'pivotCacheRecords1.xml'))],
    ['xl/pivotCache/pivotCacheRecords1.xml', cacheRecords],
  ];

  const zip = new ZipStreamWriter();
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const [name, xml] of files) {
    const raw = enc.encode(xml);
    parts.push(zip.begin(name, 0), zip.track(raw, raw), zip.end());
  }
  parts.push(zip.finish());
  const size = parts.reduce((s, p) => s + p.length, 0);
  const bytes = new Uint8Array(size);
  let off = 0;
  for (const p of parts) {
    bytes.set(p, off);
    off += p.length;
  }
  return { bytes, warnings };
}
