import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import {
  FormulaEngine,
  isFormulaError,
  type CellMutation,
  type CellUpdate,
  type GridRow,
} from '@cobalt-grid/core';
import {
  buildFunctionGallery,
  buildSaasModel,
  colLetter,
  type GalleryRow,
  type SaasKey,
  type SheetFmt,
  type SheetRow,
} from './sample-data';

type SheetId = 'plan' | 'gallery';
type StyleMap = Record<string, string | number>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MUTED = '#94a3b8';
const INPUT_STYLE: StyleMap = { color: '#1d4ed8', background: 'rgba(37, 99, 235, 0.07)' };

// snippet:start
const calc = new FormulaEngine();
// snippet:end

// ---------- Value helpers ----------

/** Turn text typed or pasted into a cell into a number, a formula or plain text. */
function parseInput(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  if (t === '') return null;
  if (t.startsWith('=')) return t;
  const pct = /^([-+]?\d+(?:\.\d+)?)\s*%$/.exec(t);
  if (pct) return Number(pct[1]) / 100;
  if (/^[-+]?\$?[\d,]*\.?\d+(?:e[-+]?\d+)?$/i.test(t)) return Number(t.replace(/[$,]/g, ''));
  return value;
}

function withCommas(n: number, digits: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function formatSheetValue(value: unknown, fmt: SheetFmt): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value !== 'number') return String(value);
  if (!Number.isFinite(value)) return String(value);
  const paren = (s: string, neg: boolean): string => (neg ? `(${s})` : s);
  switch (fmt) {
    case 'int':
      return paren(withCommas(Math.abs(Math.round(value)), 0), value < 0);
    case 'cur':
      return paren(`$${withCommas(Math.abs(Math.round(value)), 0)}`, value < 0);
    case 'cur2':
      return paren(`$${withCommas(Math.abs(value), 2)}`, value < 0);
    case 'pct':
      return `${(value * 100).toFixed(1)}%`;
    case 'dec1':
      return withCommas(value, 1);
    default:
      return Number.isInteger(value) ? value.toLocaleString('en-US') : withCommas(value, 4).replace(/\.?0+$/, '');
  }
}

function tint(value: unknown): StyleMap {
  return typeof value === 'number' && value < 0 ? { color: 'var(--cg-danger)' } : {};
}

// ---------- Financial model sheet ----------

function planColumns(): Array<CobaltGridColumn<SheetRow>> {
  const base = {
    sortable: false,
    filterable: false,
    reorderable: false,
    suppressMenu: true,
    editable: true,
  } as const;

  const label: CobaltGridColumn<SheetRow> = {
    ...base,
    key: 'A',
    title: 'A · Line item',
    width: 310,
    pinned: 'left',
    cellRenderer: ({ value, row }) => (
      <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ width: 22, textAlign: 'right', fontSize: 10.5, opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>
          {row.data.n}
        </span>
        <span>{value === null || value === undefined ? '' : String(value)}</span>
      </span>
    ),
    cellStyle: (_v, row): StyleMap | undefined => {
      const kind = row.data.kind;
      if (kind === 'section') {
        return { background: 'var(--cg-group-bg)', fontWeight: 700, fontSize: 12 };
      }
      if (kind === 'total') return { fontWeight: 600, boxShadow: 'inset 0 1px 0 var(--cg-border-strong)' };
      if (kind === 'kpi') return { fontWeight: 500 };
      return undefined;
    },
  };

  const valueColumn = (index: number, title: string, width: number): CobaltGridColumn<SheetRow> => {
    const key = colLetter(index);
    return {
      ...base,
      key,
      title: `${key} · ${title}`,
      width,
      align: 'right',
      valueSetter: (row, value) => ({ ...row.data, [key]: parseInput(value) as SheetRow[string] }),
      valueFormatter: (value, row) => formatSheetValue(value, row.data.fmt),
      cellStyle: (value, row): StyleMap => {
        const kind = row.data.kind;
        if (kind === 'section') return { background: 'var(--cg-group-bg)' };
        const style: StyleMap = { ...tint(value) };
        if (kind === 'total') {
          style.fontWeight = 600;
          style.boxShadow = 'inset 0 1px 0 var(--cg-border-strong)';
        } else if (kind === 'kpi') {
          style.fontWeight = 600;
        }
        if (typeof row.data[key] === 'number') Object.assign(style, INPUT_STYLE);
        if (key === colLetter(13)) style.fontWeight = 600;
        return style;
      },
    };
  };

  const cols: Array<CobaltGridColumn<SheetRow>> = [label];
  MONTHS.forEach((m, i) => cols.push(valueColumn(i + 1, m, 98)));
  cols.push(valueColumn(13, 'FY26', 118));
  return cols;
}

// ---------- Function gallery sheet ----------

function galleryColumns(): Array<CobaltGridColumn<GalleryRow>> {
  const base = {
    sortable: false,
    filterable: false,
    reorderable: false,
    suppressMenu: true,
    editable: true,
  } as const;
  const dataCol = (key: string, title: string, width: number, align: 'left' | 'right'): CobaltGridColumn<GalleryRow> => ({
    ...base,
    key,
    title: `${key} · ${title}`,
    width,
    align,
    valueSetter: (row, value) => ({ ...row.data, [key]: parseInput(value) as GalleryRow[string] }),
    valueFormatter: (value) => formatSheetValue(value, 'general'),
    cellStyle: (value, row) => (typeof row.data[key] === 'number' ? { ...INPUT_STYLE, ...tint(value) } : tint(value)),
  });
  return [
    { ...base, key: 'A', title: 'A · Category', width: 112, pinned: 'left', cellStyle: () => ({ color: 'var(--cg-text-muted)', fontWeight: 600 }) },
    { ...base, key: 'B', title: 'B · Function', width: 118, cellStyle: () => ({ fontWeight: 600 }) },
    {
      ...base,
      key: 'C',
      title: 'C · Formula as text',
      width: 380,
      editable: false,
      valueFormatter: (value) => (value ? `=${String(value)}` : ''),
      cellStyle: () => ({ fontFamily: 'var(--cg-font-mono)', fontSize: 12, color: 'var(--cg-text-muted)' }),
    },
    {
      ...dataCol('D', 'Live result', 220, 'left'),
      cellStyle: (value) => ({ fontWeight: 600, background: 'var(--cg-accent-soft)', ...tint(value) }),
    },
    { ...base, key: 'E', title: 'E · What it shows', width: 330 },
    dataCol('F', 'x', 70, 'right'),
    dataCol('G', 'y', 70, 'right'),
    dataCol('H', 'name', 170, 'left'),
    dataCol('I', 'region', 90, 'left'),
    dataCol('J', 'price', 90, 'right'),
  ];
}

// ---------- KPI readout ----------

interface Readout {
  revenue: unknown;
  ebitdaMargin: unknown;
  customers: unknown;
  lowestCash: unknown;
  churn: unknown;
  newGrowth: unknown;
  uplift: unknown;
}

function readModel(api: CobaltGridApi<SheetRow> | null, idOf: (k: SaasKey) => string, rowNumber: (k: SaasKey) => number): Readout | null {
  if (!api) return null;
  const rows = api.engine.getState().rawRows;
  const provider = { getRawCellValue: (r: number, c: number) => rows[r]?.data[colLetter(c)] };
  const rawOf = (k: SaasKey): unknown => api.engine.getRowById(idOf(k))?.data.B;
  const evalKey = (k: SaasKey): unknown => {
    const raw = rawOf(k);
    if (typeof raw !== 'string' || !raw.startsWith('=')) return raw;
    const res = calc.evaluate(raw, provider, { row: rowNumber(k) - 1, col: 1 });
    return isFormulaError(res) ? res.code : res;
  };
  return {
    revenue: evalKey('kRev'),
    ebitdaMargin: evalKey('kEbitda'),
    customers: evalKey('kCust'),
    lowestCash: evalKey('kLow'),
    churn: rawOf('churn'),
    newGrowth: rawOf('newGrowth'),
    uplift: rawOf('uplift'),
  };
}

interface Scenario {
  label: string;
  values: { churn: number; newGrowth: number; uplift: number };
}

const CASES: Scenario[] = [
  { label: 'Base case', values: { churn: 0.02, newGrowth: 0.03, uplift: 0.005 } },
  { label: 'Downside', values: { churn: 0.06, newGrowth: 0, uplift: 0 } },
  { label: 'Upside', values: { churn: 0.015, newGrowth: 0.05, uplift: 0.01 } },
];

const CHURN_STEPS = [0.02, 0.05, 0.08];

// ---------- Components ----------

interface PlanSheetProps {
  initialRows: Array<SheetRow | GridRow<SheetRow>>;
  store: React.MutableRefObject<Array<GridRow<SheetRow>> | null>;
  apiRef: React.MutableRefObject<CobaltGridApi<SheetRow> | null>;
  onChange: () => void;
}

const PlanSheet: React.FC<PlanSheetProps> = ({ initialRows, store, apiRef, onChange }) => {
  const columns = useMemo(planColumns, []);
  // Fixed for the life of this mount so later renders never reset the user's edits
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => store.current ?? initialRows, []);
  useEffect(
    () => () => {
      const api = apiRef.current;
      if (api) store.current = api.engine.getState().rawRows;
    },
    [apiRef, store]
  );
  return (
    <CobaltGrid<SheetRow>
      theme="alpine"
      rows={rows}
      columns={columns}
      apiRef={apiRef}
      showToolbar={false}
      showFormulaBar
      showStatusBar
      enableColumnMenu={false}
      enableCellFormatting
      enableZoom
      rowHeight={30}
      height={600}
      onCellValueChanged={onChange}
    />
  );
};

interface GallerySheetProps {
  initialRows: Array<GalleryRow | GridRow<GalleryRow>>;
  store: React.MutableRefObject<Array<GridRow<GalleryRow>> | null>;
  apiRef: React.MutableRefObject<CobaltGridApi<GalleryRow> | null>;
}

const GallerySheet: React.FC<GallerySheetProps> = ({ initialRows, store, apiRef }) => {
  const columns = useMemo(galleryColumns, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => store.current ?? initialRows, []);
  useEffect(
    () => () => {
      const api = apiRef.current;
      if (api) store.current = api.engine.getState().rawRows;
    },
    [apiRef, store]
  );
  return (
    <CobaltGrid<GalleryRow>
      theme="alpine"
      rows={rows}
      columns={columns}
      apiRef={apiRef}
      showToolbar={false}
      showFormulaBar
      showStatusBar
      enableColumnMenu={false}
      enableCellFormatting
      enableZoom
      rowHeight={30}
      height={600}
    />
  );
};

const pillStyle: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };
const groupLabel: React.CSSProperties = { fontSize: 12, color: MUTED, marginRight: 2 };

export const SpreadsheetDemo: React.FC = () => {
  const model = useMemo(buildSaasModel, []);
  const gallery = useMemo(buildFunctionGallery, []);
  const [sheet, setSheet] = useState<SheetId>('plan');
  const [tick, setTick] = useState(0);
  const planApi = useRef<CobaltGridApi<SheetRow> | null>(null);
  const galleryApi = useRef<CobaltGridApi<GalleryRow> | null>(null);
  const planStore = useRef<Array<GridRow<SheetRow>> | null>(null);
  const galleryStore = useRef<Array<GridRow<GalleryRow>> | null>(null);
  const bump = useCallback(() => setTick((t) => t + 1), []);

  // Re-read the model after every render that follows an edit or a scenario change
  const readout = useMemo(
    () => (sheet === 'plan' ? readModel(planApi.current, model.idOf, model.rowNumber) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet, tick, model]
  );

  // The first render has no api yet, so read once after mount
  useEffect(() => {
    if (sheet === 'plan') bump();
  }, [sheet, bump]);

  // snippet:start
  const applyScenario = (label: string, values: Partial<Record<'churn' | 'newGrowth' | 'uplift', number>>): void => {
    const api = planApi.current;
    if (!api) return;
    const updates: CellUpdate[] = [];
    const mutations: CellMutation[] = [];
    for (const [key, after] of Object.entries(values) as Array<['churn' | 'newGrowth' | 'uplift', number]>) {
      const rowId = model.idOf(key);
      const before = api.engine.getRowById(rowId)?.data.B;
      if (before === after) continue;
      updates.push({ rowId, colKey: 'B', value: after });
      mutations.push({ rowId, colKey: 'B', before, after });
    }
    if (updates.length === 0) return;
    api.engine.updateCells(updates);
    api.history.push(label, mutations);
    bump();
  };
  // snippet:end

  const undo = (): void => {
    const api = sheet === 'plan' ? planApi.current : galleryApi.current;
    api?.undo();
    bump();
  };
  const redo = (): void => {
    const api = sheet === 'plan' ? planApi.current : galleryApi.current;
    api?.redo();
    bump();
  };

  const churnRow = model.rowNumber('churn');
  const hints: string[] = [
    'Click any cell and read its formula in the fx bar above the grid. Blue cells are typed inputs.',
    `Press Churn 8% and watch revenue, EBITDA and cash move. The driver sits in B${churnRow}, later months copy the month before.`,
    'Select a block of months and read count, sum and average in the status bar.',
    'Drag the fill handle on any driver across the row. Formula references shift the way Excel shifts them.',
    'Copy a block, paste it into Excel or Google Sheets, then paste edits back.',
    'Type = in any cell and build your own formula. Undo and redo with Cmd or Ctrl plus Z and Y.',
    'Open Function gallery, then change the sample data in F to J and watch every result update.',
  ];

  const activeChurn = readout && typeof readout.churn === 'number' ? readout.churn : null;
  const activeCase = readout
    ? CASES.find(
        (c) =>
          readout.churn === c.values.churn && readout.newGrowth === c.values.newGrowth && readout.uplift === c.values.uplift
      )
    : undefined;

  return (
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>A real spreadsheet</h2>
          <p>
            A 12 month SaaS operating plan where almost every cell is a live formula. Edit a driver, change a scenario or
            write your own formulas.
          </p>
        </div>
        <div className="controls-bar">
          <button type="button" className={`ctrl-btn ${sheet === 'plan' ? 'active' : ''}`} onClick={() => setSheet('plan')}>
            Operating plan
          </button>
          <button type="button" className={`ctrl-btn ${sheet === 'gallery' ? 'active' : ''}`} onClick={() => setSheet('gallery')}>
            Function gallery
          </button>
          <button type="button" className="ctrl-btn" onClick={undo}>
            Undo
          </button>
          <button type="button" className="ctrl-btn" onClick={redo}>
            Redo
          </button>
        </div>
      </div>

      {sheet === 'plan' && (
        <>
          <div className="controls-bar" style={{ marginBottom: 10 }}>
            <span style={groupLabel}>Monthly churn</span>
            {CHURN_STEPS.map((c) => (
              <button
                key={c}
                type="button"
                className={`ctrl-btn ${activeChurn === c ? 'active' : ''}`}
                onClick={() => applyScenario(`Churn ${(c * 100).toFixed(0)}%`, { churn: c })}
              >
                Churn {(c * 100).toFixed(0)}%
              </button>
            ))}
            <span style={{ ...groupLabel, marginLeft: 14 }}>Whole case</span>
            {CASES.map((c) => (
              <button
                key={c.label}
                type="button"
                className={`ctrl-btn ${activeCase === c ? 'active' : ''}`}
                onClick={() => applyScenario(c.label, c.values)}
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="pill-row" style={{ marginBottom: 12 }}>
            <span className="pill" style={pillStyle}>FY revenue {readout ? formatSheetValue(readout.revenue, 'cur') : ''}</span>
            <span className="pill" style={pillStyle}>EBITDA margin {readout ? formatSheetValue(readout.ebitdaMargin, 'pct') : ''}</span>
            <span className="pill" style={pillStyle}>Year end customers {readout ? formatSheetValue(readout.customers, 'int') : ''}</span>
            <span className="pill" style={pillStyle}>Lowest cash {readout ? formatSheetValue(readout.lowestCash, 'cur') : ''}</span>
          </div>
          <PlanSheet
            initialRows={model.rows}
            store={planStore}
            apiRef={planApi}
            onChange={bump}
          />
        </>
      )}

      {sheet === 'gallery' && (
        <>
          <p style={{ margin: '0 0 12px', fontSize: 12.5, color: MUTED }}>
            Column C shows the formula as text. Column D runs the same formula live. Sample data sits in F to J, so you can
            change an input and see the result move.
          </p>
          <GallerySheet initialRows={gallery} store={galleryStore} apiRef={galleryApi} />
        </>
      )}

      <div style={{ marginTop: 16 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#cbd5e1', marginBottom: 6 }}>
          What to try
        </div>
        <ul style={{ margin: 0, paddingLeft: 18, color: MUTED, fontSize: 12.5, lineHeight: 1.7 }}>
          {hints.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      </div>
    </div>
  );
};
