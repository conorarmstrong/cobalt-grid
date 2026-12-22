import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridApi } from '@cobalt-grid/react';
import {
  exportToCSV,
  exportToHTML,
  exportToMarkdown,
  exportToXlsxBytes,
  exportWorkbookToXlsxBytes,
  importFromCSV,
  importFromXlsx,
  sheetToGrid,
  type CellDataType,
  type ColumnDef,
  type GridRow,
  type SheetGrid,
  type XlsxSheet,
} from '@cobalt-grid/core';
import { buildCustomerList, buildOrderBook, buildPriceList } from './sample-data';

type Rec = Record<string, unknown>;

interface Dataset {
  name: string;
  sheetName: string;
  columns: Array<ColumnDef<Rec>>;
  rows: Array<GridRow<Rec>>;
  isSample: boolean;
  /** Merged cells and colour rules of an Excel sheet */
  tools?: Pick<SheetGrid, 'merges' | 'conditionalFormats' | 'colourScales'>;
}

interface ParsedSheet {
  name: string;
  headers: string[];
  records: Rec[];
  /** An Excel sheet with its colours, number formats, widths and merges */
  grid?: SheetGrid;
}

interface Workbook {
  fileName: string;
  sheets: ParsedSheet[];
  active: number;
  parseMs: number;
}

type Notice = { kind: 'ok' | 'error'; text: string };

const MAX_BYTES = 40 * 1024 * 1024;
const MUTED = '#94a3b8';
const DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/;
const RATIO_HEADER = /rate|pct|percent|ratio|discount|margin|share/i;
const IDENTIFIER_HEADER = /(^|[\s_-])(id|year|zip|postcode|code|phone|sku)([\s_-]|$)/i;

// ---------- Sample dataset ----------

const SAMPLE_COLUMNS: Array<ColumnDef<Rec>> = [
  { key: 'orderId', title: 'Order', width: 110 },
  { key: 'customer', title: 'Customer', width: 190 },
  { key: 'region', title: 'Region', width: 90 },
  { key: 'orderDate', title: 'Order date', dataType: 'date', width: 120 },
  { key: 'sku', title: 'SKU', width: 210 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 80 },
  { key: 'unitPrice', title: 'Unit price', dataType: 'currency', decimals: 2, width: 120 },
  { key: 'discount', title: 'Discount', dataType: 'percent', decimals: 0, width: 100 },
  { key: 'total', title: 'Total (formula)', dataType: 'currency', decimals: 2, width: 140 },
  { key: 'shipped', title: 'Shipped', dataType: 'boolean', width: 90 },
  { key: 'status', title: 'Status', width: 120 },
];

function toRows(records: Rec[]): Array<GridRow<Rec>> {
  return records.map((data, i) => ({ id: `r${i + 1}`, data }));
}

function sampleDataset(): Dataset {
  return {
    name: 'Sample order book',
    sheetName: 'Orders',
    // Formulas address visible positions, so sorting and filtering stay off for this sheet
    columns: SAMPLE_COLUMNS.map((c) => ({ ...c, editable: true, sortable: false, filterable: false })),
    rows: toRows(buildOrderBook().map((r) => ({ ...r }))),
    isSample: true,
  };
}

// ---------- Type inference ----------

function normaliseValue(v: unknown): unknown {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    const iso = v.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19);
  }
  return v === undefined ? null : v;
}

function inferColumn(header: string, values: unknown[]): ColumnDef<Rec> {
  const filled = values.filter((v) => v !== null && v !== '');
  let dataType: CellDataType | undefined;
  let decimals: number | undefined;
  let valueFormatter: ColumnDef<Rec>['valueFormatter'];
  if (filled.length > 0) {
    if (filled.every((v) => typeof v === 'boolean')) {
      dataType = 'boolean';
    } else if (filled.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      const nums = filled as number[];
      const fractional = nums.some((n) => !Number.isInteger(n));
      if (fractional && RATIO_HEADER.test(header) && nums.every((n) => n >= 0 && n <= 1)) {
        dataType = 'percent';
        decimals = 1;
      } else {
        dataType = 'number';
        if (fractional) decimals = 2;
        if (!fractional && IDENTIFIER_HEADER.test(header)) valueFormatter = (v) => (v === null || v === undefined ? '' : String(v));
      }
    } else if (filled.every((v) => typeof v === 'string' && DATE_RE.test(v))) {
      dataType = 'date';
    }
  }
  let longest = header.length * 1.15;
  for (const v of filled.slice(0, 200)) longest = Math.max(longest, String(v).length);
  const width = Math.min(320, Math.max(84, Math.ceil(longest * 7.6 + 34)));
  const col: ColumnDef<Rec> = { key: header, title: header, width, editable: true };
  if (dataType) col.dataType = dataType;
  if (decimals !== undefined) col.decimals = decimals;
  if (valueFormatter) col.valueFormatter = valueFormatter;
  return col;
}

function datasetFromSheet(fileName: string, sheet: ParsedSheet): Dataset {
  if (sheet.grid) {
    const { columns, rows, ...tools } = sheet.grid;
    return { name: fileName, sheetName: sheet.name, columns, rows, tools, isSample: false };
  }
  const records = sheet.records.map((r) => {
    const out: Rec = {};
    for (const h of sheet.headers) out[h] = normaliseValue(r[h]);
    return out;
  });
  const sample = records.slice(0, 500);
  return {
    name: fileName,
    sheetName: sheet.name,
    columns: sheet.headers.map((h) =>
      inferColumn(
        h,
        sample.map((r) => r[h])
      )
    ),
    rows: toRows(records),
    isSample: false,
  };
}

// ---------- Hooks ----------

function useNotice(): [Notice | null, (n: Notice | null, ms?: number) => void] {
  const [notice, setNotice] = useState<Notice | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );
  const show = useCallback((n: Notice | null, ms = 3500) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setNotice(n);
    if (n && n.kind === 'ok') {
      timer.current = window.setTimeout(() => {
        timer.current = null;
        setNotice(null);
      }, ms);
    }
  }, []);
  return [notice, show];
}

function useDownloader(): (data: BlobPart, type: string, filename: string) => void {
  const urls = useRef(new Set<string>());
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const u = urls.current;
    const t = timers.current;
    return () => {
      t.forEach((id) => window.clearTimeout(id));
      t.clear();
      u.forEach((url) => URL.revokeObjectURL(url));
      u.clear();
    };
  }, []);
  return useCallback((data, type, filename) => {
    const url = URL.createObjectURL(new Blob([data], { type }));
    urls.current.add(url);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    const id = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      urls.current.delete(url);
      timers.current.delete(id);
    }, 4000);
    timers.current.add(id);
  }, []);
}

// ---------- Export helpers ----------

const baseName = (name: string): string => name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_') || 'export';

// The exporter moves formula references down past the header row itself.
function shiftSheetFormulas(row: GridRow<Rec>): GridRow<Rec> {
  return row;
}

interface Snapshot {
  rows: Array<GridRow<Rec>>;
  columns: Array<ColumnDef<Rec>>;
  rowIndex: Map<GridRow<Rec>['id'], number>;
  colIndex: Map<string, number>;
}

function snapshotOf(api: CobaltGridApi<Rec>): Snapshot {
  const s = api.engine.getState();
  const rows = s.visibleRows.filter((r) => r.kind === undefined || r.kind === 'data');
  const rowIndex = new Map<GridRow<Rec>['id'], number>();
  s.visibleRows.forEach((r, i) => rowIndex.set(r.id, i));
  const colIndex = new Map<string, number>();
  s.visibleColumns.forEach((c, i) => colIndex.set(c.key, i));
  return { rows, columns: s.visibleColumns, rowIndex, colIndex };
}

/** Rows with every formula replaced by its current result, for text based formats. */
function evaluatedRows(api: CobaltGridApi<Rec>, snap: Snapshot): Array<GridRow<Rec>> {
  return snap.rows.map((row) => {
    let data: Rec | null = null;
    for (const [k, v] of Object.entries(row.data)) {
      if (typeof v === 'string' && v.length > 1 && v.startsWith('=')) {
        const ri = snap.rowIndex.get(row.id);
        const ci = snap.colIndex.get(k);
        if (ri === undefined || ci === undefined) continue;
        data = data ?? { ...row.data };
        data[k] = api.getEvaluatedValue(ri, ci);
      }
    }
    return data ? { ...row, data } : row;
  });
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ---------- Demo ----------

export const ImportExportDemo: React.FC = () => {
  const initial = useMemo(sampleDataset, []);
  const [dataset, setDataset] = useState<Dataset>(initial);
  const [gridKey, setGridKey] = useState(0);
  const [workbook, setWorkbook] = useState<Workbook | null>(null);
  const [parseMs, setParseMs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState<string | null>(null);
  const [notice, showNotice] = useNotice();
  const apiRef = useRef<CobaltGridApi<Rec> | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const cache = useRef(new Map<number, Dataset>());
  const loadToken = useRef(0);
  const mounted = useRef(true);
  const download = useDownloader();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const mount = (next: Dataset): void => {
    setDataset(next);
    setGridKey((k) => k + 1);
  };

  const loadFile = async (file: File): Promise<void> => {
    const token = ++loadToken.current;
    setError(null);
    setFallbackText(null);
    setBusy(true);
    try {
      const lower = file.name.toLowerCase();
      if (file.size > MAX_BYTES) throw new Error(`${file.name} is ${(file.size / 1048576).toFixed(1)} MB. This demo reads files up to 40 MB.`);
      const t0 = performance.now();
      let sheets: ParsedSheet[];
      // snippet:start
      if (lower.endsWith('.xlsx')) {
        const result = await importFromXlsx(await file.arrayBuffer());
        sheets = result.sheets.map((s) => ({ name: s.name, headers: s.headers, records: s.rows, grid: sheetToGrid(s) }));
      } else if (/\.(csv|tsv|txt)$/.test(lower)) {
        const text = await file.text();
        const parsed = importFromCSV(text, { delimiter: 'auto', inferTypes: true });
        sheets = [{ name: baseName(file.name), headers: parsed.headers, records: parsed.records }];
      } else if (lower.endsWith('.xls')) {
        throw new Error('Old .xls files cannot be read. Save the sheet as .xlsx or .csv and try again.');
      } else {
        throw new Error(`${file.name} is not a spreadsheet. Drop an .xlsx, .csv or .tsv file.`);
      }
      // snippet:end
      const usable = sheets.filter((s) => s.headers.length > 0);
      if (usable.length === 0) throw new Error(`${file.name} has no rows to show.`);
      const first = datasetFromSheet(file.name, usable[0]);
      const elapsed = performance.now() - t0;
      if (token !== loadToken.current || !mounted.current) return;
      cache.current = new Map([[0, first]]);
      setWorkbook({ fileName: file.name, sheets: usable, active: 0, parseMs: elapsed });
      setParseMs(elapsed);
      mount(first);
    } catch (e) {
      if (token !== loadToken.current || !mounted.current) return;
      setError(`Could not read ${file.name}. ${errorText(e)}`);
    } finally {
      if (token === loadToken.current && mounted.current) setBusy(false);
    }
  };

  const onPick = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void loadFile(file);
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) void loadFile(file);
  };

  const resetToSample = (): void => {
    loadToken.current++;
    setError(null);
    setFallbackText(null);
    setWorkbook(null);
    setParseMs(null);
    cache.current = new Map();
    mount(sampleDataset());
  };

  const switchSheet = (index: number): void => {
    if (!workbook || index === workbook.active) return;
    const api = apiRef.current;
    if (api) cache.current.set(workbook.active, { ...dataset, rows: api.engine.getState().rawRows });
    let next = cache.current.get(index);
    if (!next) {
      try {
        next = datasetFromSheet(workbook.fileName, workbook.sheets[index]);
      } catch (e) {
        setError(`Could not open sheet ${workbook.sheets[index].name}. ${errorText(e)}`);
        return;
      }
      cache.current.set(index, next);
    }
    setError(null);
    setWorkbook({ ...workbook, active: index });
    mount(next);
  };

  // ---------- Exports ----------

  const withGrid = (action: (api: CobaltGridApi<Rec>, snap: Snapshot) => void): void => {
    const api = apiRef.current;
    if (!api) return;
    try {
      action(api, snapshotOf(api));
    } catch (e) {
      showNotice({ kind: 'error', text: `Export failed. ${errorText(e)}` });
    }
  };

  const fileStem = baseName(dataset.isSample ? 'order-book' : dataset.name);

  // snippet:start
  const exportXlsx = (): void =>
    withGrid((api, snap) => {
      const bytes = exportToXlsxBytes(snap.rows.map(shiftSheetFormulas), snap.columns, {
        sheetName: dataset.sheetName,
        headerStyle: true,
        freezeHeader: true,
        autoFilter: true,
        columnWidths: true,
        creator: 'Cobalt Grid demo',
        formulaValue: (row, col) => {
          const ri = snap.rowIndex.get(row.id);
          const ci = snap.colIndex.get(col.key);
          return ri === undefined || ci === undefined ? undefined : api.getEvaluatedValue(ri, ci);
        },
      });
      download(bytes as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${fileStem}.xlsx`);
      showNotice({ kind: 'ok', text: `Exported ${snap.rows.length.toLocaleString()} rows to ${fileStem}.xlsx` });
    });
  // snippet:end

  const exportCsv = (): void =>
    withGrid((api, snap) => {
      const text = exportToCSV(evaluatedRows(api, snap), snap.columns, { sanitizeFormulas: true, bom: true });
      download(text, 'text/csv;charset=utf-8', `${fileStem}.csv`);
      showNotice({ kind: 'ok', text: `Exported ${snap.rows.length.toLocaleString()} rows to ${fileStem}.csv with the formula guard on` });
    });

  const copyText = async (text: string, what: string, rows: number): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setFallbackText(null);
      showNotice({ kind: 'ok', text: `Copied ${what} table with ${rows.toLocaleString()} rows` });
    } catch {
      setFallbackText(text);
      showNotice({ kind: 'error', text: 'The browser blocked clipboard access. The text is below, select it and copy.' });
    }
  };

  const copyMarkdown = (): void =>
    withGrid((api, snap) => {
      void copyText(exportToMarkdown(evaluatedRows(api, snap), snap.columns), 'Markdown', snap.rows.length);
    });

  const copyHtml = (): void =>
    withGrid((api, snap) => {
      void copyText(exportToHTML(evaluatedRows(api, snap), snap.columns), 'HTML', snap.rows.length);
    });

  const downloadSample = (): void => {
    try {
      const orders = buildOrderBook();
      const orderRows = toRows(orders.map((r) => ({ ...r })));
      const customers = buildCustomerList();
      const prices = buildPriceList();
      const customerColumns: Array<ColumnDef<Rec>> = [
        { key: 'customer', title: 'Customer', width: 190 },
        { key: 'region', title: 'Region', width: 90 },
        { key: 'tier', title: 'Tier', width: 110 },
        { key: 'accountManager', title: 'Account manager', width: 170 },
        { key: 'customerSince', title: 'Customer since', dataType: 'date', width: 130 },
        { key: 'active', title: 'Active', dataType: 'boolean', width: 80 },
      ];
      const priceColumns: Array<ColumnDef<Rec>> = [
        { key: 'sku', title: 'SKU', width: 220 },
        { key: 'listPrice', title: 'List price', dataType: 'currency', decimals: 2, width: 120 },
        { key: 'currency', title: 'Currency', width: 90 },
        { key: 'leadTimeDays', title: 'Lead time (days)', dataType: 'number', width: 130 },
      ];
      const sheets: Array<XlsxSheet<Rec>> = [
        {
          name: 'Orders',
          rows: orderRows.map(shiftSheetFormulas),
          columns: SAMPLE_COLUMNS,
          autoFilter: true,
          // Cached results so viewers that do not recalculate still show totals
          formulaValue: (row) => {
            const d = row.data;
            return Math.round(Number(d.qty) * Number(d.unitPrice) * (1 - Number(d.discount)) * 100) / 100;
          },
        },
        { name: 'Customers', rows: toRows(customers.map((c) => ({ ...c }))), columns: customerColumns, autoFilter: true },
        { name: 'Price list', rows: toRows(prices.map((p) => ({ ...p }))), columns: priceColumns, autoFilter: true },
      ];
      const bytes = exportWorkbookToXlsxBytes(sheets, { creator: 'Cobalt Grid demo' });
      download(bytes as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'sample.xlsx');
      showNotice({ kind: 'ok', text: 'Saved sample.xlsx with three sheets. Drop it back in to round trip.' });
    } catch (e) {
      showNotice({ kind: 'error', text: `Could not build the sample workbook. ${errorText(e)}` });
    }
  };

  const undo = (): void => apiRef.current?.undo();
  const redo = (): void => apiRef.current?.redo();

  const onGridReady = useCallback((api: CobaltGridApi<Rec>) => {
    apiRef.current = api;
  }, []);

  return (
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>Excel in, Excel out</h2>
          <p>
            Drop a workbook or CSV, edit it in the grid and export it again. Parsing happens in your browser. Nothing is
            uploaded.
          </p>
        </div>
        <div className="controls-bar">
          <button type="button" className="ctrl-btn" onClick={downloadSample}>
            Download sample.xlsx
          </button>
          {!dataset.isSample && (
            <button type="button" className="ctrl-btn" onClick={resetToSample}>
              Back to sample data
            </button>
          )}
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragOver) setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setDragOver(false);
        }}
        onDrop={onDrop}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          padding: '14px 16px',
          marginBottom: 12,
          borderRadius: 10,
          border: `1.5px dashed ${dragOver ? '#38bdf8' : 'rgba(148, 163, 184, 0.4)'}`,
          background: dragOver ? 'rgba(56, 189, 248, 0.08)' : 'rgba(15, 23, 42, 0.4)',
          transition: 'background 0.12s ease, border-color 0.12s ease',
        }}
      >
        <div style={{ fontSize: 13, color: '#cbd5e1' }}>
          {busy ? 'Reading file...' : dragOver ? 'Release to load this file' : 'Drop an .xlsx, .csv or .tsv file here'}
          <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>
            Numbers, dates and booleans are detected per column. Delimiters are detected for text files.
          </div>
        </div>
        <div className="controls-bar">
          <button type="button" className="ctrl-btn" disabled={busy} onClick={() => fileInput.current?.click()}>
            Choose a file
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.csv,.tsv,.txt"
            onChange={onPick}
            style={{ display: 'none' }}
            aria-label="Choose a spreadsheet file"
          />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 12,
            padding: '10px 14px',
            marginBottom: 12,
            borderRadius: 8,
            fontSize: 13,
            color: '#fecaca',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
          }}
        >
          <span>{error}</span>
          <button type="button" className="ctrl-btn" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {workbook && workbook.sheets.length > 1 && (
        <div className="controls-bar" style={{ marginBottom: 12 }} role="tablist" aria-label="Worksheets">
          {workbook.sheets.map((s, i) => (
            <button
              key={`${s.name}-${i}`}
              type="button"
              role="tab"
              aria-selected={workbook.active === i}
              className={`ctrl-btn ${workbook.active === i ? 'active' : ''}`}
              onClick={() => switchSheet(i)}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}

      <div className="pill-row" style={{ marginBottom: 12 }}>
        <span className="pill">{dataset.isSample ? 'Sample data' : dataset.name}</span>
        {dataset.isSample && <span className="pill">Includes a live formula column</span>}
        {parseMs !== null && <span className="pill">Parsed in {parseMs < 10 ? parseMs.toFixed(1) : Math.round(parseMs)} ms</span>}
        <span className="pill">{dataset.rows.length.toLocaleString()} rows</span>
        <span className="pill">{dataset.columns.length} columns</span>
        {dataset.isSample && <span className="pill">Sorting off: the formula column uses cell positions</span>}
      </div>

      <div className="controls-bar" style={{ marginBottom: 12 }}>
        <button type="button" className="ctrl-btn" onClick={exportXlsx}>
          Export .xlsx
        </button>
        <button type="button" className="ctrl-btn" onClick={exportCsv}>
          Export .csv
        </button>
        <button type="button" className="ctrl-btn" onClick={copyMarkdown}>
          Copy Markdown
        </button>
        <button type="button" className="ctrl-btn" onClick={copyHtml}>
          Copy HTML
        </button>
        <button type="button" className="ctrl-btn" onClick={undo}>
          Undo
        </button>
        <button type="button" className="ctrl-btn" onClick={redo}>
          Redo
        </button>
        {notice && (
          <span
            role="status"
            style={{ fontSize: 12.5, color: notice.kind === 'ok' ? '#86efac' : '#fca5a5', marginLeft: 6 }}
          >
            {notice.text}
          </span>
        )}
      </div>

      {fallbackText !== null && (
        <textarea
          readOnly
          value={fallbackText}
          aria-label="Export text"
          rows={6}
          onFocus={(e) => e.currentTarget.select()}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            marginBottom: 12,
            padding: 10,
            borderRadius: 8,
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 12,
            color: '#e2e8f0',
            background: '#090d16',
            border: '1px solid rgba(148, 163, 184, 0.25)',
          }}
        />
      )}

      <CobaltGrid<Rec>
        key={gridKey}
        theme="obsidian"
        rows={dataset.rows}
        columns={dataset.columns}
        mergedCells={dataset.tools?.merges}
        conditionalFormats={dataset.tools?.conditionalFormats}
        colourScales={dataset.tools?.colourScales}
        enableCellFormatting
        showToolbar={!dataset.isSample}
        enableCharts={false}
        onGridReady={onGridReady}
        height={520}
      />

      <ul style={{ margin: '14px 0 0', paddingLeft: 18, color: MUTED, fontSize: 12.5, lineHeight: 1.7 }}>
        <li>Download sample.xlsx, drop it back in and use the sheet tabs to move between Orders, Customers and Price list.</li>
        <li>Edit any cell, then export. Dates, numbers, percentages and booleans keep their Excel types, with a frozen header and filters on.</li>
        <li>An Excel file keeps its cell colours, fonts, borders, number formats, merged cells and column widths. The toolbar changes them, and an Excel export writes them back.</li>
        <li>CSV export prefixes cells that start with =, +, - or @ so Excel cannot run them as formulas.</li>
      </ul>
    </div>
  );
};
