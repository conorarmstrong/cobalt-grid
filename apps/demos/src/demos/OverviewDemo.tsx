import React, { useMemo, useState } from 'react';
import { CobaltGrid, type CobaltGridColumn, type CobaltGridTheme } from '@cobalt-grid/react';

interface Account {
  id: string;
  company: string;
  segment: string;
  region: string;
  owner: string;
  arr: number;
  growth: number;
  health: number;
  trend: number[];
  seats: number;
  renewal: string;
  stage: string;
  priority: number;
  active: boolean;
}

const COMPANIES = [
  'Northwind Logistics', 'Halcyon Biotech', 'Brightline Rail', 'Meridian Health', 'Tessellate Labs',
  'Quarry Stone Supply', 'Lumen Field Energy', 'Harbor Freight Lines', 'Juniper Dental Group', 'Atlas Robotics',
  'Oakridge Mutual', 'Fathom Analytics', 'Kestrel Aerospace', 'Saffron Foods', 'Ironbark Mining',
  'Pelican Insurance', 'Vantage Point Media', 'Cinder Block Games', 'Marlowe Publishing', 'Tidewater Shipping',
  'Summit Outdoor', 'Glasswing Optics', 'Redwood Timber', 'Polaris Freight', 'Evergreen Clinics',
  'Bluebird Payments', 'Copperhead Tools', 'Sable Fashion House', 'Driftwood Hotels', 'Granite State Bank',
  'Larkspur Software', 'Orchard Grocers', 'Pinnacle Motors', 'Riverbend Utilities', 'Starling Telecom',
  'Thistle and Rye', 'Umber Coffee Roasters', 'Violet Hour Studios', 'Wren Home Goods', 'Yarrow Pharma',
];
const SEGMENTS = ['Enterprise', 'Mid-market', 'Startup'];
const REGIONS = ['EMEA', 'Americas', 'APAC'];
const OWNERS = ['Aoife Byrne', 'Marcus Chen', 'Priya Nair', 'Tomás Rivera', 'Hannah Okafor', 'Jonas Lindqvist'];
const STAGES = ['Onboarding', 'Adopting', 'Expanding', 'At risk', 'Renewing'];

function buildAccounts(): Account[] {
  let seed = 20261210;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return COMPANIES.map((company, i) => {
    const segment = SEGMENTS[Math.floor(rand() * rand() * 3)];
    const base = segment === 'Enterprise' ? 420_000 : segment === 'Mid-market' ? 96_000 : 18_000;
    const arr = Math.round((base * (0.6 + rand() * 1.8)) / 100) * 100;
    const growth = Math.round((rand() * 0.7 - 0.18) * 1000) / 1000;
    let level = 40 + rand() * 30;
    const trend = Array.from({ length: 12 }, () => {
      level = Math.max(5, level + (rand() - 0.5 + growth * 0.4) * 18);
      return Math.round(level);
    });
    const month = 1 + Math.floor(rand() * 12);
    const day = 1 + Math.floor(rand() * 28);
    return {
      id: `ACC-${1001 + i}`,
      company,
      segment,
      region: REGIONS[Math.floor(rand() * 3)],
      owner: OWNERS[Math.floor(rand() * OWNERS.length)],
      arr,
      growth,
      health: Math.round(35 + rand() * 65),
      trend,
      seats: Math.round(arr / (900 + rand() * 600)),
      renewal: `2027-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      stage: growth < -0.08 ? 'At risk' : STAGES[Math.floor(rand() * STAGES.length)],
      priority: 1 + Math.floor(rand() * 5),
      active: rand() > 0.12,
    };
  });
}

const THEMES: Array<{ id: CobaltGridTheme; label: string }> = [
  { id: 'obsidian', label: 'Obsidian' },
  { id: 'alpine', label: 'Alpine' },
  { id: 'midnight', label: 'Midnight' },
  { id: 'paper', label: 'Paper' },
  { id: 'compact-terminal', label: 'Terminal' },
  { id: 'high-contrast', label: 'High contrast' },
];

const FEATURES: Array<{ title: string; body: string }> = [
  {
    title: 'Fast by construction',
    body: 'Rows and columns are both virtualised, row elements are recycled, and sort keys are precomputed into typed arrays. 100,000 rows sort by a number column in about 14 ms.',
  },
  {
    title: 'A real spreadsheet engine',
    body: '206 Excel-compatible functions, dependency tracking, cycle detection, fill handle, multi-range selection, undo and redo, clipboard exchange with Excel and Sheets.',
  },
  {
    title: 'Analysis built in',
    body: 'Multi-level grouping with aggregates, pivot tables, tree data, master-detail, set and condition filters, charts and sparklines.',
  },
  {
    title: 'Any size of data',
    body: 'Client-side grids scroll past a million rows. The server-side row model streams tens of millions in cached blocks with sort and filter pushdown.',
  },
  {
    title: 'Excel and PDF, no dependencies',
    body: 'Typed .xlsx export with number formats, frozen headers and formulas, .xlsx and CSV import, and PDF export. The core has zero runtime dependencies.',
  },
  {
    title: 'Accessible and themeable',
    body: 'Full keyboard model, ARIA grid semantics, screen reader announcements, reduced-motion support, and seven themes built from CSS variables.',
  },
  {
    title: 'Every framework',
    body: 'A typed React component and a <cobalt-grid> custom element for Vue, Angular, Svelte, HTMX and plain HTML, on one headless TypeScript core.',
  },
  {
    title: 'MIT, all of it',
    body: 'No enterprise tier, no licence key, no watermark. Every feature on this site is in the open-source package.',
  },
];

const QUICK_START = `import { CobaltGrid } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

export function Accounts({ rows }) {
  return (
    <CobaltGrid
      rows={rows}
      columns={[
        { key: 'company', title: 'Company', pinned: 'left', flex: 1 },
        { key: 'arr', title: 'ARR', dataType: 'currency', editable: true },
        { key: 'growth', title: 'Growth', dataType: 'percent' },
        { key: 'trend', title: 'Trend', dataType: 'sparkline' },
      ]}
      showFloatingFilters
      showGroupPanel
      enableRowSelection
    />
  );
}`;

export interface OverviewDemoProps {
  demos: Array<{ id: string; label: string; blurb: string }>;
}

export const OverviewDemo: React.FC<OverviewDemoProps> = ({ demos }) => {
  const [theme, setTheme] = useState<CobaltGridTheme>('obsidian');
  const rows = useMemo(buildAccounts, []);

  const columns = useMemo<CobaltGridColumn<Account>[]>(
    () => [
      { key: 'company', title: 'Company', width: 210, pinned: 'left', editable: true },
      {
        key: 'segment',
        title: 'Segment',
        width: 130,
        dataType: 'badge',
        editable: true,
        options: [
          { label: 'Enterprise', value: 'Enterprise', color: '#6d7cff' },
          { label: 'Mid-market', value: 'Mid-market', color: '#22b8a6' },
          { label: 'Startup', value: 'Startup', color: '#e0962a' },
        ],
      },
      { key: 'region', title: 'Region', width: 110 },
      { key: 'owner', title: 'Owner', width: 150, editable: true },
      { key: 'arr', title: 'ARR', width: 130, dataType: 'currency', decimals: 0, editable: true, aggFunc: 'sum' },
      {
        key: 'growth',
        title: 'YoY growth',
        width: 120,
        dataType: 'percent',
        editable: true,
        aggFunc: 'avg',
        cellStyle: (v) =>
          typeof v === 'number' ? { color: v >= 0 ? 'var(--cg-success)' : 'var(--cg-danger)' } : undefined,
      },
      { key: 'trend', title: '12-month usage', width: 150, dataType: 'sparkline', sparkline: { type: 'area' } },
      { key: 'health', title: 'Health', width: 150, dataType: 'progress', editable: true, aggFunc: 'avg' },
      { key: 'seats', title: 'Seats', width: 100, dataType: 'number', editable: true, aggFunc: 'sum' },
      { key: 'renewal', title: 'Renewal', width: 130, dataType: 'date', editable: true },
      {
        key: 'stage',
        title: 'Stage',
        width: 130,
        dataType: 'badge',
        editable: true,
        options: [
          { label: 'Onboarding', value: 'Onboarding', color: '#38bdf8' },
          { label: 'Adopting', value: 'Adopting', color: '#a78bfa' },
          { label: 'Expanding', value: 'Expanding', color: '#34d399' },
          { label: 'At risk', value: 'At risk', color: '#f87171' },
          { label: 'Renewing', value: 'Renewing', color: '#fbbf24' },
        ],
      },
      { key: 'priority', title: 'Priority', width: 110, dataType: 'rating', editable: true },
      { key: 'active', title: 'Active', width: 90, dataType: 'boolean', editable: true },
    ],
    []
  );

  return (
    <div className="overview">
      <header className="hero">
        <p className="eyebrow">Open source data grid for the web</p>
        <h1>The data grid with nothing held back.</h1>
        <p className="lede">
          Cobalt Grid is a data grid and spreadsheet engine for React and Web Components. Pivoting,
          formulas, server-side rows, Excel export and everything else you see here ship under the MIT
          licence.
        </p>
        <div className="hero-actions">
          <a className="cta" href="#/trading">
            See it under load
          </a>
          <a className="cta cta-secondary" href="#/spreadsheet">
            Open the spreadsheet
          </a>
        </div>
        <dl className="stats">
          <div>
            <dt>100k rows sorted</dt>
            <dd>14 ms</dd>
          </div>
          <div>
            <dt>Formula functions</dt>
            <dd>206</dd>
          </div>
          <div>
            <dt>Runtime dependencies</dt>
            <dd>0</dd>
          </div>
          <div>
            <dt>Licence</dt>
            <dd>MIT</dd>
          </div>
        </dl>
      </header>

      <section className="demo-card">
        <div className="demo-header">
          <div>
            <h2>Try it</h2>
            <p>
              Drag a header onto the bar to group. Type <code>&gt;200000</code> under ARR. Select a
              range and drag the corner handle. Right-click any cell.
            </p>
          </div>
          <div className="controls-bar" role="group" aria-label="Theme">
            {THEMES.map((th) => (
              <button
                key={th.id}
                type="button"
                className={`ctrl-btn${theme === th.id ? ' active' : ''}`}
                aria-pressed={theme === th.id}
                onClick={() => setTheme(th.id)}
              >
                {th.label}
              </button>
            ))}
          </div>
        </div>
        <CobaltGrid<Account>
          theme={theme}
          rows={rows}
          columns={columns}
          height={520}
          showFloatingFilters
          showGroupPanel
          enableRowSelection
          enableZoom
          enableFind
        />
      </section>

      <section className="feature-grid" aria-label="Features">
        {FEATURES.map((f) => (
          <article key={f.title} className="feature">
            <h3>{f.title}</h3>
            <p>{f.body}</p>
          </article>
        ))}
      </section>

      <section className="split-grid">
        <div className="demo-card">
          <h2 className="card-title">Quick start</h2>
          <pre className="code-box" tabIndex={0}>
            <code>{`npm install\nnpm run dev`}</code>
          </pre>
          <pre className="code-box" tabIndex={0}>
            <code>{QUICK_START}</code>
          </pre>
        </div>
        <div className="demo-card">
          <h2 className="card-title">Demos</h2>
          <ul className="demo-list">
            {demos.map((d) => (
              <li key={d.id}>
                <a href={`#/${d.id}`}>
                  <strong>{d.label}</strong>
                  <span>{d.blurb}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
};
