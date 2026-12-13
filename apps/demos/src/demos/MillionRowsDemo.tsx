import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import { BigDataGenerator, type BigRow } from './perf-data';

const SIZES = [100_000, 500_000, 1_000_000, 2_000_000] as const;
const CHUNK = 100_000;

const STATUS_OPTIONS = [
  { label: 'Pending', value: 'Pending', color: '#94a3b8' },
  { label: 'Processing', value: 'Processing', color: '#38bdf8' },
  { label: 'Shipped', value: 'Shipped', color: '#a78bfa' },
  { label: 'Delivered', value: 'Delivered', color: '#22c55e' },
  { label: 'Returned', value: 'Returned', color: '#f43f5e' },
];
const SEGMENT_OPTIONS = [
  { label: 'Enterprise', value: 'Enterprise', color: '#6366f1' },
  { label: 'Mid-market', value: 'Mid-market', color: '#0ea5e9' },
  { label: 'SMB', value: 'SMB', color: '#14b8a6' },
  { label: 'Consumer', value: 'Consumer', color: '#f59e0b' },
];

const COLUMNS: CobaltGridColumn<BigRow>[] = [
  { key: 'id', title: 'ID', dataType: 'number', width: 96, pinned: 'left', valueFormatter: (v) => String(v) },
  { key: 'orderNo', title: 'Order', width: 118 },
  { key: 'customer', title: 'Customer', width: 170 },
  { key: 'country', title: 'Country', width: 130 },
  { key: 'region', title: 'Region', width: 160 },
  { key: 'segment', title: 'Segment', dataType: 'badge', width: 120, options: SEGMENT_OPTIONS },
  { key: 'category', title: 'Category', width: 120 },
  { key: 'product', title: 'Product', width: 170 },
  { key: 'channel', title: 'Channel', width: 120 },
  { key: 'status', title: 'Status', dataType: 'badge', width: 120, options: STATUS_OPTIONS },
  { key: 'priority', title: 'Priority', dataType: 'rating', width: 110 },
  { key: 'quantity', title: 'Qty', dataType: 'number', width: 80, aggFunc: 'sum' },
  { key: 'unitPrice', title: 'Unit price', dataType: 'currency', width: 110 },
  { key: 'discount', title: 'Discount', dataType: 'percent', decimals: 0, width: 96 },
  { key: 'amount', title: 'Amount', dataType: 'currency', width: 120, aggFunc: 'sum' },
  { key: 'margin', title: 'Margin', dataType: 'percent', decimals: 1, width: 96, aggFunc: 'avg' },
  { key: 'orderDate', title: 'Ordered', dataType: 'date', width: 112 },
  { key: 'shipDate', title: 'Shipped', dataType: 'date', width: 112 },
  { key: 'delivered', title: 'Delivered', dataType: 'boolean', width: 96 },
  { key: 'satisfaction', title: 'Satisfaction', dataType: 'progress', width: 140 },
  { key: 'score', title: 'Score', dataType: 'number', decimals: 1, width: 90, aggFunc: 'avg' },
];

type OpKey = 'sortNum' | 'sortText' | 'filter' | 'search' | 'group' | 'clear';
interface OpResult {
  engine: number;
  paint: number;
}

const OPS: ReadonlyArray<{ key: OpKey; label: string }> = [
  { key: 'sortNum', label: 'Sort Amount' },
  { key: 'sortText', label: 'Sort Customer' },
  { key: 'filter', label: 'Filter Amount > 5,000' },
  { key: 'search', label: 'Search "Nair"' },
  { key: 'group', label: 'Group by Category' },
  { key: 'clear', label: 'Clear all' },
];

const fmtMs = (ms: number): string => `${ms < 10 ? ms.toFixed(1) : Math.round(ms).toLocaleString('en-US')} ms`;

export const MillionRowsDemo: React.FC = () => {
  const [size, setSize] = useState<number>(1_000_000);
  const [rows, setRows] = useState<BigRow[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [genMs, setGenMs] = useState<number | null>(null);
  const [results, setResults] = useState<Partial<Record<OpKey, OpResult>>>({});
  const [running, setRunning] = useState<OpKey | null>(null);
  const apiRef = useRef<CobaltGridApi<BigRow> | null>(null);
  const runId = useRef(0);
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  }, []);

  const generate = useCallback(
    (count: number) => {
      const id = ++runId.current;
      apiRef.current = null;
      setRows(null);
      setResults({});
      setGenMs(null);
      setProgress(0);
      const gen = new BigDataGenerator(count);
      const out: BigRow[] = [];
      const t0 = performance.now();
      const pump = () => {
        if (id !== runId.current) return;
        gen.fill(out, CHUNK);
        if (gen.done) {
          setGenMs(performance.now() - t0);
          setRows(out);
          return;
        }
        setProgress(gen.produced / count);
        later(pump, 0);
      };
      later(pump, 30); // let the "Generating" state paint first
    },
    [later]
  );

  useEffect(() => {
    generate(size);
    const pending = timers.current;
    return () => {
      // runId is a counter, not a DOM ref, so reading it at cleanup is intended.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      runId.current++;
      pending.forEach(clearTimeout);
      pending.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeSize = (n: number) => {
    setSize(n);
    generate(n);
  };

  const run = (key: OpKey) => {
    const api = apiRef.current;
    if (!api || running) return;
    setRunning(key);
    later(() => {
      const engine = api.engine;
      // snippet:start
      if (key !== 'clear') {
        engine.batch(() => {
          engine.setSortModel([]);
          engine.clearFilters();
          engine.setGrouping({ columns: [] });
        });
      }
      const t0 = performance.now();
      switch (key) {
        case 'sortNum':
          engine.setSortModel([{ colKey: 'amount', direction: 'desc' }]);
          break;
        case 'sortText':
          engine.setSortModel([{ colKey: 'customer', direction: 'asc' }]);
          break;
        case 'filter':
          engine.setFilters([{ colKey: 'amount', operator: 'gt', value: 5000 }]);
          break;
        case 'search':
          engine.setQuickSearch('Nair');
          break;
        case 'group':
          engine.setGrouping({ columns: ['category'] });
          break;
        case 'clear':
          engine.batch(() => {
            engine.setSortModel([]);
            engine.clearFilters();
            engine.setGrouping({ columns: [] });
          });
          break;
      }
      const engineMs = performance.now() - t0;
      // snippet:end
      // Wait for React to render and the browser to paint the result
      requestAnimationFrame(() =>
        later(() => {
          setResults((r) => ({ ...r, [key]: { engine: engineMs, paint: performance.now() - t0 } }));
          setRunning(null);
        }, 0)
      );
    }, 30);
  };

  const jump = (where: 'first' | 'middle' | 'last') => {
    const api = apiRef.current;
    if (!api) return;
    const count = api.state.visibleRows.length;
    api.scrollToRow(where === 'first' ? 0 : where === 'middle' ? Math.floor(count / 2) : count - 1);
  };

  const generating = rows === null;

  return (
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>One million rows, in the browser</h2>
          <p>
            Plain objects, no server. Run the benchmarks, drag Category into the group panel, or type &gt;9000 in the
            Amount filter.
          </p>
        </div>
        <div className="controls-bar">
          {SIZES.map((n) => (
            <button
              key={n}
              type="button"
              className={`ctrl-btn ${size === n ? 'active' : ''}`}
              disabled={generating}
              onClick={() => changeSize(n)}
            >
              {n >= 1_000_000 ? `${n / 1_000_000}M` : `${n / 1000}k`} rows
            </button>
          ))}
        </div>
      </div>

      <div className="controls-bar" style={{ marginBottom: 8 }}>
        {OPS.map((op) => {
          const res = results[op.key];
          return (
            <button
              key={op.key}
              type="button"
              className={`ctrl-btn ${running === op.key ? 'active' : ''}`}
              disabled={generating || running !== null}
              onClick={() => run(op.key)}
            >
              {op.label}
              {res ? `  ${fmtMs(res.engine)}` : ''}
            </button>
          );
        })}
      </div>
      <div className="controls-bar" style={{ marginBottom: 12 }}>
        <button type="button" className="ctrl-btn" disabled={generating} onClick={() => jump('first')}>
          Scroll to first
        </button>
        <button type="button" className="ctrl-btn" disabled={generating} onClick={() => jump('middle')}>
          Scroll to middle
        </button>
        <button type="button" className="ctrl-btn" disabled={generating} onClick={() => jump('last')}>
          Scroll to last
        </button>
        <span className="pill">
          {generating
            ? `Generating ${size.toLocaleString('en-US')} rows... ${Math.round(progress * 100)}%`
            : `${(rows?.length ?? 0).toLocaleString('en-US')} rows x ${COLUMNS.length} columns`}
        </span>
        {genMs !== null && <span className="pill">Generated in {fmtMs(genMs)}</span>}
        {OPS.map((op) => {
          const res = results[op.key];
          return res ? (
            <span key={op.key} className="pill">
              {op.label}: {fmtMs(res.engine)} engine, {fmtMs(res.paint)} to paint
            </span>
          ) : null;
        })}
      </div>

      {rows ? (
        <CobaltGrid<BigRow>
          enableZoom
          enableFind
          key={rows.length}
          theme="obsidian"
          rows={rows}
          columns={COLUMNS}
          showFloatingFilters
          showGroupPanel
          height={560}
          onGridReady={(api) => {
            apiRef.current = api;
          }}
        />
      ) : (
        <div
          role="status"
          style={{
            height: 560,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            border: '1px solid rgba(148, 163, 184, 0.16)',
            borderRadius: 10,
            color: '#94a3b8',
            fontSize: 13.5,
          }}
        >
          <span>Generating {size.toLocaleString('en-US')} rows</span>
          <div style={{ width: 280, height: 6, borderRadius: 3, background: 'rgba(148, 163, 184, 0.2)', overflow: 'hidden' }}>
            <div style={{ width: `${Math.round(progress * 100)}%`, height: '100%', background: '#38bdf8', transition: 'width 120ms linear' }} />
          </div>
        </div>
      )}
    </div>
  );
};
