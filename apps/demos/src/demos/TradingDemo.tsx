import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import type { GridRow } from '@cobalt-grid/core';
import { MarketSim, generateInstruments, type InstrumentRow } from './perf-data';

const SIZES = [1_000, 5_000, 25_000, 100_000] as const;
const RATES = [100, 1_000, 5_000] as const;
const TICK_MS = 40;
const TOTALS_EVERY = 4;

const GAIN = 'var(--cg-success)';
const LOSS = 'var(--cg-danger)';

const isTotals = (row: GridRow<InstrumentRow>): boolean => row.kind === 'pinned-bottom';

function signColor(value: unknown): Record<string, string> | undefined {
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return undefined;
  return { color: n > 0 ? GAIN : LOSS };
}

function fixed(decimals: number, signed = false) {
  return (value: unknown, row: GridRow<InstrumentRow>): string => {
    if (isTotals(row)) return '';
    const n = Number(value);
    if (!Number.isFinite(n)) return '';
    const text = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    if (!signed) return n < 0 ? `-${text}` : text;
    return `${n > 0 ? '+' : n < 0 ? '-' : ''}${text}`;
  };
}

function compactMoney(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(value / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `$${(value / 1e6).toFixed(0)}M`;
  return `$${value.toLocaleString('en-US')}`;
}

const COLUMNS: CobaltGridColumn<InstrumentRow>[] = [
  { key: 'ticker', title: 'Ticker', width: 96, pinned: 'left', groupHeader: 'Instrument', cellStyle: () => ({ fontWeight: 700 }) },
  { key: 'name', title: 'Name', width: 200, groupHeader: 'Instrument' },
  { key: 'sector', title: 'Sector', width: 160, groupHeader: 'Instrument' },
  { key: 'exchange', title: 'Exch', width: 84, groupHeader: 'Instrument' },

  { key: 'last', title: 'Last', dataType: 'number', width: 100, align: 'right', groupHeader: 'Quote', flashOnChange: true, valueFormatter: (v, r) => fixed(2)(v, r) },
  { key: 'bid', title: 'Bid', dataType: 'number', width: 92, align: 'right', groupHeader: 'Quote', flashOnChange: true, valueFormatter: (v, r) => fixed(2)(v, r) },
  { key: 'ask', title: 'Ask', dataType: 'number', width: 92, align: 'right', groupHeader: 'Quote', flashOnChange: true, valueFormatter: (v, r) => fixed(2)(v, r) },
  { key: 'spread', title: 'Spread', dataType: 'number', width: 84, align: 'right', groupHeader: 'Quote', valueFormatter: (v, r) => fixed(2)(v, r) },

  { key: 'chg', title: 'Chg', dataType: 'number', width: 90, align: 'right', groupHeader: 'Day', flashOnChange: true, valueFormatter: (v, r) => fixed(2, true)(v, r), cellStyle: signColor },
  {
    key: 'chgPct',
    title: 'Chg %',
    dataType: 'number',
    width: 92,
    align: 'right',
    groupHeader: 'Day',
    flashOnChange: true,
    valueFormatter: (v, r) => (isTotals(r) ? '' : `${fixed(2, true)(v, r)}%`),
    cellStyle: signColor,
  },
  { key: 'volume', title: 'Volume', dataType: 'number', width: 112, align: 'right', groupHeader: 'Day', valueFormatter: (v) => Number(v).toLocaleString('en-US') },
  { key: 'vwap', title: 'VWAP', dataType: 'number', width: 92, align: 'right', groupHeader: 'Day', valueFormatter: (v, r) => fixed(2)(v, r) },
  { key: 'spark', title: 'Intraday', dataType: 'sparkline', width: 130, groupHeader: 'Day', sparkline: { type: 'line', color: '#38bdf8' } },

  { key: 'mktCap', title: 'Mkt cap', dataType: 'number', width: 100, align: 'right', groupHeader: 'Position', valueFormatter: (v) => compactMoney(Number(v)) },
  { key: 'position', title: 'Position', dataType: 'number', width: 100, align: 'right', groupHeader: 'Position', valueFormatter: (v, r) => (isTotals(r) ? '' : fixed(0)(v, r)), cellStyle: signColor },
  {
    key: 'pnl',
    title: 'Unrealised P&L',
    dataType: 'number',
    width: 140,
    align: 'right',
    groupHeader: 'Position',
    flashOnChange: true,
    valueFormatter: (v) => `${Number(v) < 0 ? '-' : ''}$${Math.abs(Number(v)).toLocaleString('en-US')}`,
    cellStyle: signColor,
  },
];

interface Stats {
  ups: number;
  total: number;
  txMs: number | null;
}

export const TradingDemo: React.FC = () => {
  const [size, setSize] = useState<number>(5_000);
  const [rate, setRate] = useState<number>(1_000);
  const [playing, setPlaying] = useState(false);
  const [stats, setStats] = useState<Stats>({ ups: 0, total: 0, txMs: null });

  const apiRef = useRef<CobaltGridApi<InstrumentRow> | null>(null);
  const totalRef = useRef(0);

  const data = useMemo(() => {
    const rows = generateInstruments(size);
    return { rows, sim: new MarketSim(rows) };
  }, [size]);
  const pinnedBottom = useMemo(() => [data.sim.totals()], [data]);

  const changeSize = useCallback((n: number) => {
    apiRef.current = null;
    totalRef.current = 0;
    setStats({ ups: 0, total: 0, txMs: null });
    setSize(n);
  }, []);

  const togglePlay = useCallback(() => {
    setPlaying((p) => {
      if (p) setStats((s) => ({ ...s, ups: 0 }));
      return !p;
    });
  }, []);

  useEffect(() => {
    if (!playing) return undefined;
    const sim = data.sim;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = performance.now();
    let windowStart = last;
    let windowCount = 0;
    let carry = 0;
    let ticks = 0;
    let txMs: number | null = null;

    const step = () => {
      if (cancelled) return;
      const now = performance.now();
      carry += (rate * (now - last)) / 1000;
      last = now;
      // snippet:start
      const n = Math.floor(carry);
      const engine = apiRef.current?.engine;
      if (n > 0 && engine) {
        carry -= n;
        const tick = sim.tick(n);
        const t0 = performance.now();
        engine.applyTransaction({ update: tick.updates as InstrumentRow[], merge: true, live: true });
        txMs = performance.now() - t0;
        ticks++;
        if (ticks % TOTALS_EVERY === 0) engine.setPinnedBottomRows([tick.totals]);
        windowCount += n;
        totalRef.current += n;
      }
      // snippet:end
      if (now - windowStart >= 500) {
        const ups = (windowCount * 1000) / (now - windowStart);
        setStats({ ups, total: totalRef.current, txMs });
        windowStart = now;
        windowCount = 0;
      }
      timer = setTimeout(step, Math.max(0, TICK_MS - (performance.now() - now)));
    };
    timer = setTimeout(step, TICK_MS);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [playing, rate, data]);

  return (
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>Live trading desk</h2>
          <p>
            Press Stream prices, then sort Chg % to watch movers, or type &gt;100 in the Last filter. Every tick lands as one
            transaction.
          </p>
        </div>
        <div className="controls-bar">
          <button type="button" className={`ctrl-btn ${playing ? 'active' : ''}`} onClick={togglePlay}>
            {playing ? 'Pause stream' : 'Stream prices'}
          </button>
          {RATES.map((r) => (
            <button key={r} type="button" className={`ctrl-btn ${rate === r ? 'active' : ''}`} onClick={() => setRate(r)}>
              {r.toLocaleString('en-US')}/s
            </button>
          ))}
        </div>
      </div>

      <div className="controls-bar" style={{ marginBottom: 12 }}>
        {SIZES.map((n) => (
          <button key={n} type="button" className={`ctrl-btn ${size === n ? 'active' : ''}`} onClick={() => changeSize(n)}>
            {n >= 1000 ? `${n / 1000}k` : n} instruments
          </button>
        ))}
        <span className="pill">{playing ? `${Math.round(stats.ups).toLocaleString('en-US')} updates/s achieved` : 'Stream paused'}</span>
        <span className="pill">{stats.total.toLocaleString('en-US')} updates applied</span>
        <span className="pill">
          Last transaction: {stats.txMs === null ? 'n/a' : `${stats.txMs.toFixed(stats.txMs < 10 ? 2 : 1)} ms`}
        </span>
      </div>

      <CobaltGrid<InstrumentRow>
        key={size}
        theme="compact-terminal"
        rows={data.rows}
        columns={COLUMNS}
        pinnedBottomRows={pinnedBottom}
        showFloatingFilters
        liveUpdatesControl
        height={600}
        onGridReady={(api) => {
          apiRef.current = api;
        }}
      />
    </div>
  );
};
