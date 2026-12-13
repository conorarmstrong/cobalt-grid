import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridColumn, type CobaltGridTheme } from '@cobalt-grid/react';

interface ReleaseRow {
  id: string;
  project: string;
  owner: string;
  status: string;
  progress: number;
  budget: number;
  variance: number;
  velocity: number[];
  quality: number;
  shipped: boolean;
  due: string;
}

const PROJECTS: Array<[string, string]> = [
  ['Billing portal rewrite', 'Aoife Byrne'],
  ['Mobile checkout', 'Marcus Chen'],
  ['Search relevance tuning', 'Priya Nair'],
  ['Data residency controls', 'Tomas Rivera'],
  ['Partner API v3', 'Hannah Okafor'],
  ['Onboarding checklist', 'Jonas Lindqvist'],
  ['Invoice PDF templates', 'Aoife Byrne'],
  ['SSO and SCIM', 'Marcus Chen'],
  ['Usage analytics dashboard', 'Priya Nair'],
  ['Webhook retries', 'Tomas Rivera'],
  ['Audit export', 'Hannah Okafor'],
  ['Dark mode polish', 'Jonas Lindqvist'],
  ['Tax engine upgrade', 'Aoife Byrne'],
  ['Offline sync', 'Marcus Chen'],
  ['Role based access', 'Priya Nair'],
  ['Email deliverability', 'Tomas Rivera'],
  ['In-app messaging', 'Hannah Okafor'],
  ['Multi-currency pricing', 'Jonas Lindqvist'],
  ['Self-serve refunds', 'Aoife Byrne'],
  ['Accessibility audit fixes', 'Marcus Chen'],
  ['Import wizard', 'Priya Nair'],
  ['Status page automation', 'Tomas Rivera'],
  ['Saved views', 'Hannah Okafor'],
  ['Calendar integration', 'Jonas Lindqvist'],
  ['Cost allocation tags', 'Aoife Byrne'],
  ['Performance budget', 'Marcus Chen'],
  ['Slack notifications', 'Priya Nair'],
  ['Customer health score', 'Tomas Rivera'],
];

const STATUS_CYCLE = ['Planned', 'Building', 'Building', 'Testing', 'Shipped', 'Building', 'Testing', 'Blocked'];

function buildReleases(): ReleaseRow[] {
  let seed = 7719;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  return PROJECTS.map(([project, owner], i) => {
    const status = STATUS_CYCLE[(i * 3 + 1) % STATUS_CYCLE.length];
    const progress =
      status === 'Shipped' ? 100 : status === 'Planned' ? Math.round(rand() * 12) : Math.round(25 + rand() * 65);
    let level = 10 + rand() * 20;
    const velocity = Array.from({ length: 8 }, () => {
      level = Math.max(2, level + (rand() - 0.4) * 14);
      return Math.round(level);
    });
    const day = 1 + Math.floor(rand() * 28);
    const month = 1 + Math.floor(rand() * 4);
    return {
      id: `REL-${201 + i}`,
      project,
      owner,
      status,
      progress,
      budget: Math.round((18 + rand() * 210) * 1000),
      variance: Math.round((rand() * 0.36 - 0.12) * 1000) / 1000,
      velocity,
      quality: 1 + Math.floor(rand() * 5),
      shipped: status === 'Shipped',
      due: `2027-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  });
}

const THEMES: Array<{ id: CobaltGridTheme; label: string }> = [
  { id: 'obsidian', label: 'Obsidian' },
  { id: 'alpine', label: 'Alpine' },
  { id: 'midnight', label: 'Midnight' },
  { id: 'paper', label: 'Paper' },
  { id: 'liquid-glass', label: 'Liquid glass' },
  { id: 'compact-terminal', label: 'Compact terminal' },
  { id: 'high-contrast', label: 'High contrast' },
];

const DENSITIES: Array<{ px: number; label: string }> = [
  { px: 28, label: 'Compact' },
  { px: 36, label: 'Default' },
  { px: 44, label: 'Roomy' },
];

/** Themes the <cobalt-grid> element styles itself for. */
const WC_THEMES = ['obsidian', 'alpine', 'midnight', 'paper', 'liquid-glass', 'compact-terminal', 'high-contrast'] as const;
type WcTheme = (typeof WC_THEMES)[number];

const WC_EVENTS = [
  'cobalt-cell-edit',
  'cobalt-sort-change',
  'cobalt-row-click',
  'cobalt-filter-change',
  'cobalt-export',
] as const;

// snippet:start
function wcMarkup(theme: WcTheme): string {
  return `<cobalt-grid theme="${theme}" editable height="280px">
  <table>
    <thead>
      <tr>
        <th data-key="stack">Stack</th>
        <th data-key="path">Integration path</th>
        <th data-key="steps" data-type="number">Setup steps</th>
      </tr>
    </thead>
    <tbody>
      <tr data-id="s1"><td>HTMX and server HTML</td><td>Render a table, the element upgrades it</td><td>2</td></tr>
      <tr data-id="s2"><td>Angular</td><td>CUSTOM_ELEMENTS_SCHEMA, bind (cobalt-cell-edit)</td><td>3</td></tr>
      <tr data-id="s3"><td>Vue</td><td>Treat cobalt- tags as custom elements</td><td>3</td></tr>
      <tr data-id="s4"><td>Svelte</td><td>Use the tag directly, on:cobalt-row-click</td><td>2</td></tr>
      <tr data-id="s5"><td>Plain HTML</td><td>One module import, one tag</td><td>2</td></tr>
    </tbody>
  </table>
</cobalt-grid>`;
}
// snippet:end

// snippet:start
const WC_LISTEN_SNIPPET = `const grid = document.querySelector('cobalt-grid');
grid.addEventListener('cobalt-cell-edit', (e) => {
  const { rowId, colKey, value } = e.detail;
});
// Also emitted: cobalt-sort-change, cobalt-row-click,
// cobalt-filter-change, cobalt-export`;
// snippet:end

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return [109, 124, 255];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function describeDetail(detail: unknown): string {
  if (detail === null || typeof detail !== 'object') return '';
  const d = detail as Record<string, unknown>;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(d)) {
    if (k === 'content') continue;
    if (k === 'row') {
      parts.push('row');
      continue;
    }
    parts.push(`${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
  }
  return parts.join(', ');
}

interface EventLine {
  id: number;
  name: string;
  detail: string;
}

export const ThemesWebComponentDemo: React.FC = () => {
  const [theme, setTheme] = useState<CobaltGridTheme>('obsidian');
  const [rowHeight, setRowHeight] = useState(36);
  const [accent, setAccent] = useState('#6d7cff');
  const [radius, setRadius] = useState(10);
  const [branded, setBranded] = useState(false);
  const [copied, setCopied] = useState(false);

  const [wcTheme, setWcTheme] = useState<WcTheme>('obsidian');
  const [wcEvents, setWcEvents] = useState<EventLine[]>([]);
  const wcHostRef = useRef<HTMLDivElement | null>(null);
  const eventSeq = useRef(0);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const rows = useMemo(buildReleases, []);

  const columns = useMemo<CobaltGridColumn<ReleaseRow>[]>(
    () => [
      { key: 'project', title: 'Project', width: 210, editable: true, pinned: 'left' },
      { key: 'owner', title: 'Owner', width: 140 },
      {
        key: 'status',
        title: 'Status',
        width: 115,
        dataType: 'badge',
        editable: true,
        options: [
          { label: 'Planned', value: 'Planned', color: '#94a3b8' },
          { label: 'Building', value: 'Building', color: '#38bdf8' },
          { label: 'Testing', value: 'Testing', color: '#fbbf24' },
          { label: 'Blocked', value: 'Blocked', color: '#f87171' },
          { label: 'Shipped', value: 'Shipped', color: '#34d399' },
        ],
      },
      { key: 'progress', title: 'Progress', width: 150, dataType: 'progress', editable: true },
      { key: 'budget', title: 'Budget', width: 110, dataType: 'currency', decimals: 0, editable: true },
      { key: 'variance', title: 'Variance', width: 100, dataType: 'percent', editable: true },
      { key: 'velocity', title: 'Velocity, 8 weeks', width: 150, dataType: 'sparkline', sparkline: { type: 'bar' } },
      { key: 'quality', title: 'Quality', width: 110, dataType: 'rating', editable: true },
      { key: 'shipped', title: 'Shipped', width: 85, dataType: 'boolean', editable: true },
      { key: 'due', title: 'Due', width: 120, dataType: 'date', editable: true },
    ],
    []
  );

  const brandVars = useMemo(() => {
    const [r, g, b] = hexToRgb(accent);
    return {
      '--cg-accent': accent,
      '--cg-accent-soft': `rgba(${r}, ${g}, ${b}, 0.16)`,
      '--cg-range-bg': `rgba(${r}, ${g}, ${b}, 0.12)`,
      '--cg-radius': `${radius}px`,
    };
  }, [accent, radius]);

  const gridStyle = useMemo<React.CSSProperties | undefined>(
    () => (branded ? (brandVars as React.CSSProperties) : undefined),
    [branded, brandVars]
  );

  const brandCss = `.my-grid {
  --cg-accent: ${brandVars['--cg-accent']};
  --cg-accent-soft: ${brandVars['--cg-accent-soft']};
  --cg-range-bg: ${brandVars['--cg-range-bg']};
  --cg-radius: ${brandVars['--cg-radius']};
}`;

  const copyCss = useCallback(() => {
    void navigator.clipboard?.writeText(brandCss).then(() => {
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1500);
    });
  }, [brandCss]);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    []
  );

  const resetBrand = () => {
    setBranded(false);
    setAccent('#6d7cff');
    setRadius(10);
  };

  // Mount a real <cobalt-grid>. It upgrades the child <table> in connectedCallback.
  useEffect(() => {
    const host = wcHostRef.current;
    if (!host) return;
    host.innerHTML = wcMarkup('obsidian');
    const el = host.querySelector('cobalt-grid');
    if (!el) return;
    const onEvent = (e: Event) => {
      const detail = e instanceof CustomEvent ? describeDetail(e.detail) : '';
      eventSeq.current += 1;
      const line: EventLine = { id: eventSeq.current, name: e.type, detail };
      setWcEvents((prev) => [line, ...prev].slice(0, 6));
    };
    for (const name of WC_EVENTS) el.addEventListener(name, onEvent);
    return () => {
      for (const name of WC_EVENTS) el.removeEventListener(name, onEvent);
      host.replaceChildren();
    };
  }, []);

  // Theme is an observed attribute, so changing it re-renders without remounting.
  useEffect(() => {
    wcHostRef.current?.querySelector('cobalt-grid')?.setAttribute('theme', wcTheme);
  }, [wcTheme]);

  const labelStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 12.5,
    color: 'var(--ink-2)',
  };

  return (
    <div>
      <div className="demo-card">
        <div className="demo-header">
          <div>
            <h2>Theme playground</h2>
            <p>
              Seven built-in themes, three densities, and a brand override. Switch themes, then pick
              an accent colour and corner radius. Everything is plain CSS variables set on the grid.
            </p>
          </div>
        </div>

        <div className="controls-bar" style={{ marginBottom: 10 }}>
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`ctrl-btn ${theme === t.id ? 'active' : ''}`}
              aria-pressed={theme === t.id}
              onClick={() => setTheme(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="controls-bar" style={{ marginBottom: 14, gap: 14 }}>
          <span style={labelStyle}>Density</span>
          {DENSITIES.map((d) => (
            <button
              key={d.px}
              type="button"
              className={`ctrl-btn ${rowHeight === d.px ? 'active' : ''}`}
              aria-pressed={rowHeight === d.px}
              onClick={() => setRowHeight(d.px)}
            >
              {d.label} {d.px}px
            </button>
          ))}
        </div>

        <div className={theme === 'liquid-glass' ? 'glass-stage' : undefined}>
          <CobaltGrid
            theme={theme}
            rows={rows}
            columns={columns}
            rowHeight={rowHeight}
            style={gridStyle}
            height={440}
            showStatusBar
          />
        </div>
      </div>

      <div className="demo-card">
        <div className="demo-header">
          <div>
            <h2>Custom brand</h2>
            <p>
              Pick a colour to override the theme accent on the grid above. The CSS below is exactly
              what is applied, so you can paste it onto your own grid class.
            </p>
          </div>
          <div className="controls-bar" style={{ gap: 16 }}>
            <label style={labelStyle}>
              Accent
              <input
                type="color"
                value={accent}
                aria-label="Accent colour"
                onChange={(e) => {
                  setAccent(e.target.value);
                  setBranded(true);
                }}
              />
            </label>
            <label style={labelStyle}>
              Corner radius
              <input
                type="range"
                min={0}
                max={20}
                value={radius}
                aria-label="Corner radius in pixels"
                onChange={(e) => {
                  setRadius(Number(e.target.value));
                  setBranded(true);
                }}
              />
              <span className="pill">{radius}px</span>
            </label>
            <button type="button" className="ctrl-btn" onClick={resetBrand} disabled={!branded}>
              Reset
            </button>
          </div>
        </div>
        <pre className="code-box" tabIndex={0}>
          <code>{brandCss}</code>
        </pre>
        <div className="controls-bar">
          <button type="button" className="ctrl-btn" onClick={copyCss}>
            {copied ? 'Copied' : 'Copy CSS'}
          </button>
          <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>
            {branded ? 'Applied to the grid above.' : 'Not applied yet. Change a control to apply it.'}
          </span>
        </div>
      </div>

      <div className="demo-card">
        <div className="demo-header">
          <div>
            <h2>The web component</h2>
            <p>
              This is a real <code>&lt;cobalt-grid&gt;</code> custom element built from the HTML table
              below. Double-click a cell to edit, click a header to sort, click a row, or use the
              search box and export buttons. Each event it dispatches shows up in the list.
            </p>
          </div>
          <div className="controls-bar">
            {WC_THEMES.map((t) => (
              <button
                key={t}
                type="button"
                className={`ctrl-btn ${wcTheme === t ? 'active' : ''}`}
                aria-pressed={wcTheme === t}
                onClick={() => setWcTheme(t)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className={wcTheme === 'liquid-glass' ? 'glass-stage' : undefined}>
          <div ref={wcHostRef} />
        </div>
        <p style={{ margin: '8px 0 14px', fontSize: 12.5, color: 'var(--ink-3)' }}>
          The element has the same seven themes as the React component.
        </p>

        <div className="split-grid">
          <div>
            <pre className="code-box" tabIndex={0}>
              <code>{wcMarkup(wcTheme)}</code>
            </pre>
            <pre className="code-box" tabIndex={0}>
              <code>{WC_LISTEN_SNIPPET}</code>
            </pre>
          </div>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginBottom: 6 }}>
              Events from the element, newest first
            </div>
            <pre className="code-box" tabIndex={0} style={{ minHeight: 120 }} aria-live="polite">
              <code>
                {wcEvents.length === 0
                  ? 'Nothing yet. Edit a cell or sort a column.'
                  : wcEvents.map((ev) => `${ev.name}  ${ev.detail}`).join('\n')}
              </code>
            </pre>
            <div className="controls-bar">
              <button type="button" className="ctrl-btn" onClick={() => setWcEvents([])}>
                Clear list
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
