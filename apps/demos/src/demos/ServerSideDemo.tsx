import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import type { ColumnFilter, ServerBlockRequest, ServerBlockResponse, ServerDataSource } from '@cobalt-grid/core';
import { mulberry32 } from './perf-data';

// ---------------------------------------------------------------- the fake server

const TOTAL = 10_000_000;
const BLOCK_SIZE = 200;
const MAX_CACHED_BLOCKS = 30;
const EPOCH = Date.UTC(2024, 0, 1);
const STEP_MS = 3_000; // one order every three seconds, so placedAt is monotonic in id

interface OrderRow {
  id: number;
  orderRef: string;
  placedAt: string;
  customer: string;
  symbol: string;
  side: string;
  qty: number;
  limitPrice: number;
  notional: number;
  desk: string;
  region: string;
  status: string;
  filled: number;
}

function weighted(entries: ReadonlyArray<readonly [string, number]>, seed: number): string[] {
  const out: string[] = [];
  for (const [label, n] of entries) for (let k = 0; k < n; k++) out.push(label);
  const rng = mulberry32(seed);
  for (let k = out.length - 1; k > 0; k--) {
    const j = Math.floor(rng() * (k + 1));
    [out[k], out[j]] = [out[j], out[k]];
  }
  return out;
}

// Pure functions of (i mod length), so every filter can be solved arithmetically.
const STATUS_MAP = weighted([['Filled', 9], ['Working', 4], ['New', 3], ['Cancelled', 2], ['Rejected', 2]], 11); // 20
const REGION_MAP = weighted([['North America', 7], ['Europe', 6], ['Asia Pacific', 5], ['Latin America', 2], ['Middle East', 1]], 23); // 21
const DESK_MAP = weighted([['Cash Equities', 6], ['Derivatives', 4], ['Program Trading', 3], ['Electronic', 3]], 37); // 16
const PERIOD = 1680; // lcm(20, 21, 16)

const STATUS_OPTIONS = [
  { label: 'Filled', value: 'Filled', color: '#22c55e' },
  { label: 'Working', value: 'Working', color: '#38bdf8' },
  { label: 'New', value: 'New', color: '#a78bfa' },
  { label: 'Cancelled', value: 'Cancelled', color: '#f59e0b' },
  { label: 'Rejected', value: 'Rejected', color: '#f43f5e' },
];
const REGION_OPTIONS = ['North America', 'Europe', 'Asia Pacific', 'Latin America', 'Middle East'].map((v) => ({ label: v, value: v }));
const DESK_OPTIONS = ['Cash Equities', 'Derivatives', 'Program Trading', 'Electronic'].map((v) => ({ label: v, value: v }));

const FIRST = ['Aoife', 'Liam', 'Priya', 'Mateo', 'Hannah', 'Kenji', 'Sofia', 'Omar', 'Chloe', 'Lukas', 'Amara', 'Noah', 'Elena', 'Rahul', 'Grace', 'Tomas'];
const LAST = ['Murphy', 'Nair', 'Garcia', 'Schmidt', 'Okafor', 'Tanaka', 'Rossi', 'Haddad', 'Dubois', 'Novak', 'Walsh', 'Kim', 'Silva', 'Patel', 'Byrne', 'Fischer'];
const SYMBOLS = [
  'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'JPM', 'V', 'UNH', 'XOM', 'JNJ', 'WMT', 'PG', 'HD', 'CVX',
  'KO', 'PEP', 'COST', 'NFLX', 'ADBE', 'CRM', 'AMD', 'INTC', 'BAC', 'GS', 'CAT', 'BA', 'DIS', 'PFE', 'LLY', 'ORCL',
];

function hash32(n: number): number {
  let h = (n ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Row i of the 10,000,000 row dataset. Computed on demand, never stored. */
function makeRow(i: number): OrderRow {
  const h = hash32(i);
  const h2 = hash32(i + 0x51ed27);
  const status = STATUS_MAP[i % 20];
  const qty = (1 + (h % 40)) * 25;
  const limitPrice = Math.round((8 + ((h2 >>> 4) % 90_000) / 100) * 100) / 100;
  let filled = 0;
  if (status === 'Filled') filled = 100;
  else if (status === 'Working') filled = 5 + (h2 % 90);
  else if (status === 'Cancelled') filled = h2 % 60;
  return {
    id: i + 1,
    orderRef: `ORD-${String(i + 1).padStart(8, '0')}`,
    placedAt: new Date(EPOCH + i * STEP_MS).toISOString().replace('T', ' ').slice(0, 19),
    customer: `${FIRST[(h >>> 8) % 16]} ${LAST[(h >>> 14) % 16]}`,
    symbol: SYMBOLS[(h >>> 3) % SYMBOLS.length],
    side: (h & 1) === 0 ? 'Buy' : 'Sell',
    qty,
    limitPrice,
    notional: Math.round(qty * limitPrice * 100) / 100,
    desk: DESK_MAP[i % 16],
    region: REGION_MAP[i % 21],
    status,
    filled,
  };
}

function labelTest(f: ColumnFilter): (label: string) => boolean {
  const raw = f.value;
  const needle = String(raw ?? '').toLowerCase();
  const list = Array.isArray(raw) ? raw.map(String) : [String(raw ?? '')];
  switch (f.operator) {
    case 'in': return (l) => list.includes(l);
    case 'notIn': return (l) => !list.includes(l);
    case 'equals': return (l) => l.toLowerCase() === needle;
    case 'notEquals': return (l) => l.toLowerCase() !== needle;
    case 'contains': return (l) => l.toLowerCase().includes(needle);
    case 'notContains': return (l) => !l.toLowerCase().includes(needle);
    case 'startsWith': return (l) => l.toLowerCase().startsWith(needle);
    case 'endsWith': return (l) => l.toLowerCase().endsWith(needle);
    case 'isEmpty': return () => false;
    default: return () => true;
  }
}

interface Plan {
  total: number;
  descending: boolean;
  /** Ascending list of residues (mod PERIOD) that satisfy every filter. */
  residues: number[];
}

let planCache: { sig: string; plan: Plan } | null = null;

function buildPlan(req: ServerBlockRequest): Plan {
  const sig = JSON.stringify([req.filters, req.quickSearch, req.sortModel]);
  if (planCache && planCache.sig === sig) return planCache.plan;

  const tests: Array<{ map: string[]; mod: number; test: (l: string) => boolean }> = [];
  for (const f of req.filters) {
    const spec = f.colKey === 'status' ? STATUS_MAP : f.colKey === 'region' ? REGION_MAP : f.colKey === 'desk' ? DESK_MAP : null;
    if (spec) tests.push({ map: spec, mod: spec.length, test: labelTest(f) });
  }
  const q = req.quickSearch.trim().toLowerCase();
  const residues: number[] = [];
  for (let r = 0; r < PERIOD; r++) {
    let ok = true;
    for (const t of tests) {
      if (!t.test(t.map[r % t.mod])) {
        ok = false;
        break;
      }
    }
    if (ok && q) {
      ok =
        STATUS_MAP[r % 20].toLowerCase().includes(q) ||
        REGION_MAP[r % 21].toLowerCase().includes(q) ||
        DESK_MAP[r % 16].toLowerCase().includes(q);
    }
    if (ok) residues.push(r);
  }

  const m = residues.length;
  const rem = TOTAL % PERIOD;
  let below = 0;
  while (below < m && residues[below] < rem) below++;
  const total = m === 0 ? 0 : Math.floor(TOTAL / PERIOD) * m + below;
  const sort = req.sortModel.find((s) => s.colKey === 'id' || s.colKey === 'placedAt');
  const plan: Plan = { total, descending: sort?.direction === 'desc', residues };
  planCache = { sig, plan };
  return plan;
}

/** The index (0-based, ascending id order) of the nth matching row. */
function nthMatch(plan: Plan, n: number): number {
  const m = plan.residues.length;
  return Math.floor(n / m) * PERIOD + plan.residues[n % m];
}

function fetchBlock(req: ServerBlockRequest): ServerBlockResponse<OrderRow> {
  const plan = buildPlan(req);
  const end = Math.min(req.endRow, plan.total);
  const rows: OrderRow[] = [];
  for (let n = req.startRow; n < end; n++) {
    rows.push(makeRow(nthMatch(plan, plan.descending ? plan.total - 1 - n : n)));
  }
  return { rows, totalRows: plan.total };
}

// ---------------------------------------------------------------- the demo

const COLUMNS: CobaltGridColumn<OrderRow>[] = [
  { key: 'id', title: 'Seq', dataType: 'number', width: 110, pinned: 'left', filterable: false, valueFormatter: (v) => Number(v).toLocaleString('en-US') },
  { key: 'orderRef', title: 'Order ref', width: 130, sortable: false, filterable: false },
  { key: 'placedAt', title: 'Placed at (UTC)', width: 170, filterable: false },
  { key: 'customer', title: 'Client', width: 150, sortable: false, filterable: false },
  { key: 'symbol', title: 'Symbol', width: 90, sortable: false, filterable: false, cellStyle: () => ({ fontWeight: 700 }) },
  {
    key: 'side',
    title: 'Side',
    width: 80,
    sortable: false,
    filterable: false,
    cellStyle: (v) => ({ color: v === 'Buy' ? 'var(--cg-success)' : 'var(--cg-danger)' }),
  },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90, align: 'right', sortable: false, filterable: false },
  { key: 'limitPrice', title: 'Limit', dataType: 'currency', width: 100, align: 'right', sortable: false, filterable: false },
  { key: 'notional', title: 'Notional', dataType: 'currency', width: 130, align: 'right', sortable: false, filterable: false },
  { key: 'desk', title: 'Desk', dataType: 'select', options: DESK_OPTIONS, width: 150, sortable: false },
  { key: 'region', title: 'Region', dataType: 'select', options: REGION_OPTIONS, width: 140, sortable: false },
  { key: 'status', title: 'Status', dataType: 'badge', options: STATUS_OPTIONS, width: 120, sortable: false },
  { key: 'filled', title: 'Filled', dataType: 'progress', width: 140, sortable: false, filterable: false },
];

interface Stats {
  requests: number;
  rows: number;
  failed: number;
  total: number;
  last: string;
}

export const ServerSideDemo: React.FC = () => {
  const [latency, setLatency] = useState(150);
  const [failing, setFailing] = useState(false);
  const [stats, setStats] = useState<Stats>({ requests: 0, rows: 0, failed: 0, total: TOTAL, last: 'none yet' });

  const latencyRef = useRef(latency);
  const failingRef = useRef(failing);
  latencyRef.current = latency;
  failingRef.current = failing;
  const apiRef = useRef<CobaltGridApi<OrderRow> | null>(null);
  const mounted = useRef(false);
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  // In-flight requests are left to finish on unmount. Cancelling them here would also
  // cancel the grid's first request under React StrictMode, which mounts effects twice.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // snippet:start
  const dataSource = useMemo<ServerDataSource<OrderRow>>(
    () => ({
      blockSize: BLOCK_SIZE,
      maxCachedBlocks: MAX_CACHED_BLOCKS,
      getRows: (req) =>
        new Promise<ServerBlockResponse<OrderRow>>((resolve, reject) => {
          const started = performance.now();
          const wait = latencyRef.current;
          const t = setTimeout(() => {
            timers.current.delete(t);
            const label = `${(req.startRow + 1).toLocaleString('en-US')} to ${req.endRow.toLocaleString('en-US')}`;
            if (failingRef.current && Math.random() < 0.3) {
              if (mounted.current) setStats((s) => ({ ...s, requests: s.requests + 1, failed: s.failed + 1, last: `${label} failed` }));
              reject(new Error('Upstream timeout (simulated)'));
              return;
            }
            const res = fetchBlock(req);
            const ms = performance.now() - started;
            if (mounted.current) setStats((s) => ({
              ...s,
              requests: s.requests + 1,
              rows: s.rows + res.rows.length,
              total: res.totalRows ?? s.total,
              last: `${label} in ${Math.round(ms)} ms`,
            }));
            resolve(res);
          }, wait);
          timers.current.add(t);
        }),
    }),
    []
  );
  // snippet:end

  const jump = useCallback((row: number) => {
    const api = apiRef.current;
    if (!api) return;
    const count = api.state.totalRowCount;
    api.scrollToRow(Math.max(0, Math.min(row, count - 1)));
  }, []);

  const resetCounters = () =>
    setStats((s) => ({ requests: 0, rows: 0, failed: 0, total: s.total, last: 'none yet' }));

  return (
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>Server-side row model: 10 million rows</h2>
          <p>
            Drag the scrollbar anywhere. Sort Seq or Placed at, pick a Status or Region, or search for a desk. The
            server computes each block on demand.
          </p>
        </div>
        <div className="controls-bar">
          <button type="button" className="ctrl-btn" onClick={() => jump(0)}>
            Row 1
          </button>
          <button type="button" className="ctrl-btn" onClick={() => jump(4_999_999)}>
            Row 5,000,000
          </button>
          <button type="button" className="ctrl-btn" onClick={() => jump(Number.MAX_SAFE_INTEGER)}>
            Last row
          </button>
        </div>
      </div>

      <div className="controls-bar" style={{ marginBottom: 12 }}>
        <label style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8 }}>
          Latency {latency} ms
          <input
            type="range"
            min={0}
            max={800}
            step={50}
            value={latency}
            onChange={(e) => setLatency(Number(e.target.value))}
            style={{ width: 150 }}
            aria-label="Simulated latency in milliseconds"
          />
        </label>
        <button type="button" className={`ctrl-btn ${failing ? 'active' : ''}`} onClick={() => setFailing((f) => !f)}>
          {failing ? 'Failing 30% of requests' : 'Simulate failures'}
        </button>
        <button type="button" className="ctrl-btn" onClick={() => apiRef.current?.engine.refreshServerSide()}>
          Refetch
        </button>
        <button type="button" className="ctrl-btn" onClick={resetCounters}>
          Reset counters
        </button>
        <span className="pill">{stats.total.toLocaleString('en-US')} matching rows</span>
        <span className="pill">{stats.requests.toLocaleString('en-US')} requests</span>
        <span className="pill">{stats.rows.toLocaleString('en-US')} rows transferred</span>
        {stats.failed > 0 && <span className="pill">{stats.failed} failed</span>}
        <span className="pill">Last block: {stats.last}</span>
        <span className="pill">Cache: {MAX_CACHED_BLOCKS} blocks of {BLOCK_SIZE}</span>
      </div>

      <CobaltGrid<OrderRow>
        theme="obsidian"
        columns={COLUMNS}
        serverSide={dataSource}
        showFloatingFilters
        height={560}
        onGridReady={(api) => {
          apiRef.current = api;
        }}
      />
    </div>
  );
};
