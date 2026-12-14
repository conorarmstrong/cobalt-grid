// Cobalt Grid benchmark suite.
//   npm run build:packages && npm run bench            (console table)
//   node scripts/benchmark.mjs --md                    (Markdown table for the README)
//   node scripts/benchmark.mjs --json                  (machine-readable, used by scripts/bench-compare.mjs)
// Each case is warmed up once, then run several times; the median is reported.
import { performance } from 'node:perf_hooks';
import os from 'node:os';
import {
  GridEngine,
  FormulaEngine,
  AxisVirtualizer,
  createEnterprisePipelineHook,
  exportToCSV,
  exportToXlsxBytes,
} from '../packages/core/dist/index.js';
import { buildPivotTable } from '../packages/core/dist/enterprise-engine.js';

const MARKDOWN = process.argv.includes('--md');
const JSON_OUT = process.argv.includes('--json');
const QUIET = MARKDOWN || JSON_OUT;
const results = [];

function bench(label, fn, { runs = 7, warmup = 1, setup } = {}) {
  const times = [];
  for (let i = 0; i < runs + warmup; i++) {
    const ctx = setup ? setup() : undefined;
    const t0 = performance.now();
    fn(ctx);
    const ms = performance.now() - t0;
    if (i >= warmup) times.push(ms); // the first `warmup` runs are not timed
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  results.push({ label, median, min: times[0] });
  if (!QUIET) console.log(`${label.padEnd(58)} ${median.toFixed(2).padStart(9)} ms`);
}

const REGIONS = ['EMEA', 'AMER', 'APAC', 'LATAM'];
const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'];
const PRODUCTS = ['Cloud', 'AI Studio', 'Edge', 'Security'];

function makeRows(n) {
  const rows = new Array(n);
  for (let i = 0; i < n; i++) {
    rows[i] = {
      id: `R-${i}`,
      region: REGIONS[i % 4],
      quarter: QUARTERS[(i >> 2) % 4],
      product: PRODUCTS[(i >> 4) % 4],
      customer: `Customer ${(i * 7919) % n}`,
      revenue: 1000 + ((i * 7919) % 50000),
      units: 1 + (i % 100),
    };
  }
  return rows;
}

const columns = [
  { key: 'id', title: 'ID' },
  { key: 'region', title: 'Region' },
  { key: 'quarter', title: 'Quarter' },
  { key: 'product', title: 'Product' },
  { key: 'customer', title: 'Customer' },
  { key: 'revenue', title: 'Revenue', dataType: 'currency', aggFunc: 'sum' },
  { key: 'units', title: 'Units', dataType: 'number', aggFunc: 'sum' },
];

const N = 100_000;
const rows = makeRows(N);
const newEngine = (data = rows) => {
  const engine = new GridEngine({ rows: data, columns });
  engine.registerPipelineHook(createEnterprisePipelineHook());
  return engine;
};

if (!QUIET) console.log(`\n=== Cobalt Grid benchmark: ${N.toLocaleString()} rows x ${columns.length} columns ===\n`);

// Calibration case for scripts/bench-compare.mjs. It is plain JavaScript that does not touch the engine, so
// dividing every other case by it cancels most of the difference in speed between machines.
const CALIBRATION_LABEL = 'Calibration: sort 200,000 objects';
bench(CALIBRATION_LABEL, () => {
  const items = new Array(200_000);
  for (let i = 0; i < items.length; i++) items[i] = { k: (i * 7919) % 200_003, v: i };
  items.sort((a, b) => a.k - b.k);
  return items[0].v;
});

// This case takes about 2 ms and allocates about 5 MB a run, so a young-generation GC pause lands on a few
// runs in every three or four. Few runs can all be hit on a small CI runner, so it gets many runs and a longer
// warm-up. The best time is what bench-compare.mjs uses.
bench('Create engine (100k rows)', () => newEngine(), { runs: 40, warmup: 5 });

bench('Sort by a number column', (e) => e.setSortModel([{ colKey: 'revenue', direction: 'desc' }]), {
  setup: newEngine,
});
bench('Sort by a text column (100k distinct values)', (e) => e.setSortModel([{ colKey: 'customer', direction: 'asc' }]), {
  setup: newEngine,
});
// The alphanumeric sort type ranks over its own lazy part, which loads on the first such sort
const alnumEngine = () => {
  const engine = new GridEngine({ rows, columns: columns.map((c) => (c.key === 'customer' ? { ...c, sortType: 'alphanumeric' } : c)) });
  engine.registerPipelineHook(createEnterprisePipelineHook());
  return engine;
};
alnumEngine().setSortModel([{ colKey: 'customer', direction: 'asc' }]);
await new Promise((resolve) => setTimeout(resolve, 100));
bench('Sort by an alphanumeric column (100k distinct values)', (e) => e.setSortModel([{ colKey: 'customer', direction: 'asc' }]), {
  setup: alnumEngine,
});
bench(
  'Sort by two columns (text, then number)',
  (e) =>
    e.setSortModel([
      { colKey: 'region', direction: 'asc' },
      { colKey: 'revenue', direction: 'desc' },
    ]),
  { setup: newEngine }
);
// A getter that costs about a microsecond. A cheaper one is not worth caching: the map costs about as much.
const heavyScore = (r) => {
  let x = r.data.revenue;
  for (let i = 0; i < 40; i++) x = Math.sqrt(x + i) * Math.log(r.data.units + 2) + Math.sin(x);
  return x + r.data.customer.length;
};
// A computed column read by sort and filter many times. `cacheValue` works each row out once.
const computedEngine = (cacheValue) => () =>
  new GridEngine({
    rows,
    columns: [
      ...columns,
      { key: 'score', title: 'Score', dataType: 'number', cacheValue, valueGetter: heavyScore },
    ],
  });
const useComputed = (e) => {
  e.setSortModel([{ colKey: 'score', direction: 'desc' }]);
  e.setColumnFilter({ colKey: 'score', operator: 'gte', value: 500 });
  e.setSortModel([{ colKey: 'score', direction: 'asc' }]);
  e.setColumnFilter({ colKey: 'score', operator: 'gte', value: 800 });
};
bench('Computed column: sort and filter four times (valueGetter)', useComputed, { setup: computedEngine(false) });
bench('Computed column: sort and filter four times (cacheValue)', useComputed, { setup: computedEngine(true) });
bench('Filter: revenue >= 25000', (e) => e.setColumnFilter({ colKey: 'revenue', operator: 'gte', value: 25000 }), {
  setup: newEngine,
});
bench('Quick search across all columns (first keystroke)', (e) => e.setQuickSearch('cloud 77'), {
  setup: newEngine,
});
bench('Quick search across all columns (next keystroke)', (e) => e.setQuickSearch('cloud 771'), {
  setup: () => {
    const e = newEngine();
    e.setQuickSearch('cloud 77');
    return e;
  },
});
bench('Group by two columns with sum aggregates', (e) => e.setGrouping({ columns: ['region', 'product'], defaultExpanded: false }), {
  setup: newEngine,
});
bench(
  'Pivot: region x quarter, sum of revenue',
  () =>
    buildPivotTable(
      rows.map((data, i) => ({ id: i, data })),
      columns,
      {
        enabled: true,
        rowGroupColumns: ['region'],
        pivotColumns: ['quarter'],
        valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
        showRowTotals: true,
        showGrandTotal: true,
      }
    )
);
bench('Edit one cell while sorted by another column', (e) => e.updateCell('R-500', 'units', 7), {
  setup: () => {
    const e = newEngine();
    e.setSortModel([{ colKey: 'revenue', direction: 'desc' }]);
    return e;
  },
});
bench(
  'Apply 1,000 row updates in one transaction',
  (e) => e.applyTransaction({ update: rows.slice(0, 1000).map((r) => ({ id: r.id, units: r.units + 1 })), merge: true }),
  { setup: newEngine }
);
bench('Resize a column', (e) => e.setColumnWidth('customer', 240), { setup: newEngine });
bench('Virtualizer: 1,000 viewport queries over 1M rows', () => {
  const v = new AxisVirtualizer({ count: 1_000_000, defaultSize: 36, overscan: 6 });
  for (let i = 0; i < 1000; i++) v.getRange(i * 3600, 720);
});
bench('Formula engine: 10,000 evaluations', () => {
  const fe = new FormulaEngine();
  const provider = { getRawCellValue: (r, c) => (r + 1) * (c + 2) };
  for (let i = 0; i < 10_000; i++) fe.evaluate('=SUM(A1:C3) * 1.15 + IF(A1 > 0, 10, 0)', provider);
});

const exportRows = rows.slice(0, 10_000).map((data, i) => ({ id: i, data }));
bench('Export 10,000 rows to CSV', () => exportToCSV(exportRows, columns));
bench('Export 10,000 rows to .xlsx', () => exportToXlsxBytes(exportRows, columns, { sheetName: 'Bench' }));

const million = makeRows(1_000_000);
bench('Create engine (1,000,000 rows)', () => newEngine(million), { runs: 3 });
bench('Sort 1,000,000 rows by a number column', (e) => e.setSortModel([{ colKey: 'revenue', direction: 'desc' }]), {
  runs: 3,
  setup: () => newEngine(million),
});

const movingIds = Array.from({ length: 200_000 }, (_, i) => `R-${i * 2}`);
bench(
  'Move 200,000 of 1,000,000 rows to the end',
  (e) => e.moveRows(movingIds, 'R-999999', 'after', 'drag'),
  { runs: 3, setup: () => newEngine(million) }
);

if (JSON_OUT) {
  console.log(
    JSON.stringify({
      schema: 1,
      calibration: CALIBRATION_LABEL,
      node: process.version,
      cpu: os.cpus()[0].model,
      cases: results.map(({ label, median, min }) => ({ label, median, min })),
    })
  );
} else if (MARKDOWN) {
  console.log('| Operation | Median time |');
  console.log('| --- | ---: |');
  for (const r of results.filter((x) => x.label !== CALIBRATION_LABEL)) {
    const ms = r.median < 10 ? r.median.toFixed(2) : r.median.toFixed(1);
    console.log(`| ${r.label} | ${ms} ms |`);
  }
  console.log(`\n${os.cpus()[0].model}, Node ${process.version}.`);
} else {
  console.log(`\n${os.cpus()[0].model}, Node ${process.version}\n`);
}
