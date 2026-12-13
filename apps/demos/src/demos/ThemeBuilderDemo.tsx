import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridColumn, type CobaltGridTheme } from '@cobalt-grid/react';

interface TeamRow {
  id: number;
  name: string;
  team: string;
  status: string;
  progress: number;
  budget: number;
  shipped: boolean;
}

const NAMES = ['Aoife Byrne', 'Marcus Chen', 'Priya Nair', 'Tomas Rivera', 'Hannah Okafor', 'Jonas Lindqvist'];
const TEAMS = ['Billing', 'Checkout', 'Search', 'Platform'];
const STATUSES = ['Planned', 'Building', 'Testing', 'Blocked', 'Shipped'];

const ROWS: TeamRow[] = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1,
  name: NAMES[i % NAMES.length],
  team: TEAMS[(i * 3) % TEAMS.length],
  status: STATUSES[(i * 7) % STATUSES.length],
  progress: (i * 37) % 101,
  budget: 12000 + ((i * 7919) % 90000),
  shipped: i % 4 === 0,
}));

const COLUMNS: CobaltGridColumn<TeamRow>[] = [
  { key: 'name', title: 'Name', width: 150, editable: true, pinned: 'left' },
  { key: 'team', title: 'Team', width: 110 },
  {
    key: 'status',
    title: 'Status',
    width: 110,
    dataType: 'badge',
    options: [
      { label: 'Planned', value: 'Planned', color: '#94a3b8' },
      { label: 'Building', value: 'Building', color: '#38bdf8' },
      { label: 'Testing', value: 'Testing', color: '#fbbf24' },
      { label: 'Blocked', value: 'Blocked', color: '#f87171' },
      { label: 'Shipped', value: 'Shipped', color: '#34d399' },
    ],
  },
  { key: 'progress', title: 'Progress', width: 140, dataType: 'progress' },
  { key: 'budget', title: 'Budget', width: 100, dataType: 'currency', decimals: 0, editable: true },
  { key: 'shipped', title: 'Shipped', width: 80, dataType: 'boolean' },
];

const THEMES: Array<{ id: CobaltGridTheme; label: string }> = [
  { id: 'obsidian', label: 'Obsidian' },
  { id: 'alpine', label: 'Alpine' },
  { id: 'midnight', label: 'Midnight' },
  { id: 'paper', label: 'Paper' },
  { id: 'liquid-glass', label: 'Liquid glass' },
  { id: 'compact-terminal', label: 'Compact terminal' },
  { id: 'high-contrast', label: 'High contrast' },
];

type Vars = Record<string, string>;

/** Obsidian values, the base every other theme starts from. Mirrors docs/THEMING.md. */
const BASE: Vars = {
  '--cg-font-family': "'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  '--cg-font-mono': "'JetBrains Mono', 'SF Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  '--cg-font-size': '13px',
  '--cg-header-height': '38px',
  '--cg-radius': '10px',
  '--cg-radius-sm': '6px',
  '--cg-cell-padding': '12px',
  '--cg-bg': '#0b0d12',
  '--cg-root-bg': 'var(--cg-bg)',
  '--cg-surface': '#10131a',
  '--cg-surface-elevated': '#171b24',
  '--cg-header-bg': '#10131a',
  '--cg-pinned-bg': '#0e1117',
  '--cg-group-bg': '#121620',
  '--cg-row-stripe': '#0d1016',
  '--cg-row-hover': '#151923',
  '--cg-row-selected': '#171d33',
  '--cg-backdrop': 'none',
  '--cg-shadow': '0 14px 40px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.35)',
  '--cg-pin-shadow': 'rgba(0, 0, 0, 0.35)',
  '--cg-skeleton': 'rgba(148, 163, 184, 0.14)',
  '--cg-border': '#1e232e',
  '--cg-border-strong': '#2b3140',
  '--cg-text': '#e6e9ef',
  '--cg-text-muted': '#8a93a6',
  '--cg-accent': '#6d7cff',
  '--cg-accent-contrast': '#ffffff',
  '--cg-accent-soft': 'rgba(109, 124, 255, 0.16)',
  '--cg-range-bg': 'rgba(109, 124, 255, 0.12)',
  '--cg-success': '#34d399',
  '--cg-danger': '#f87171',
  '--cg-warning': '#fbbf24',
  '--cg-flash-up': 'rgba(52, 211, 153, 0.34)',
  '--cg-flash-down': 'rgba(248, 113, 113, 0.34)',
};

/** Variables each theme changes from the obsidian base. */
const OVERRIDES: Record<CobaltGridTheme, Vars> = {
  obsidian: {},
  alpine: {
    '--cg-bg': '#ffffff',
    '--cg-surface': '#f7f8fa',
    '--cg-surface-elevated': '#ffffff',
    '--cg-header-bg': '#f7f8fa',
    '--cg-row-hover': '#f3f6fb',
    '--cg-row-stripe': '#fbfcfd',
    '--cg-row-selected': '#e8f0fe',
    '--cg-group-bg': '#f3f5f9',
    '--cg-pinned-bg': '#fcfcfd',
    '--cg-border': '#e6e9ee',
    '--cg-border-strong': '#d3d8e0',
    '--cg-text': '#12161f',
    '--cg-text-muted': '#667085',
    '--cg-accent': '#2563eb',
    '--cg-accent-soft': 'rgba(37, 99, 235, 0.12)',
    '--cg-range-bg': 'rgba(37, 99, 235, 0.09)',
    '--cg-success': '#059669',
    '--cg-danger': '#dc2626',
    '--cg-warning': '#d97706',
    '--cg-flash-up': 'rgba(5, 150, 105, 0.22)',
    '--cg-flash-down': 'rgba(220, 38, 38, 0.2)',
    '--cg-shadow': '0 12px 32px rgba(16, 24, 40, 0.14), 0 2px 6px rgba(16, 24, 40, 0.08)',
    '--cg-pin-shadow': 'rgba(16, 24, 40, 0.1)',
    '--cg-skeleton': 'rgba(16, 24, 40, 0.08)',
  },
  midnight: {
    '--cg-bg': '#070b1a',
    '--cg-surface': '#0b1124',
    '--cg-surface-elevated': '#111a33',
    '--cg-header-bg': '#0b1124',
    '--cg-row-hover': '#0f1730',
    '--cg-row-stripe': '#090e1f',
    '--cg-row-selected': '#13214a',
    '--cg-group-bg': '#0d142b',
    '--cg-pinned-bg': '#090f21',
    '--cg-border': '#18223f',
    '--cg-border-strong': '#243257',
    '--cg-text': '#e4ebff',
    '--cg-text-muted': '#8493bd',
    '--cg-accent': '#38bdf8',
    '--cg-accent-contrast': '#04121c',
    '--cg-accent-soft': 'rgba(56, 189, 248, 0.16)',
    '--cg-range-bg': 'rgba(56, 189, 248, 0.11)',
  },
  paper: {
    '--cg-font-family': "'Source Serif 4', 'Iowan Old Style', Georgia, serif",
    '--cg-bg': '#fbf9f4',
    '--cg-surface': '#f4f1e8',
    '--cg-surface-elevated': '#fffdf8',
    '--cg-header-bg': '#f4f1e8',
    '--cg-row-hover': '#f3efe3',
    '--cg-row-stripe': '#f8f5ed',
    '--cg-row-selected': '#ece4cf',
    '--cg-group-bg': '#f0ecdf',
    '--cg-pinned-bg': '#f8f5ec',
    '--cg-border': '#e4dece',
    '--cg-border-strong': '#cfc7b2',
    '--cg-text': '#26221a',
    '--cg-text-muted': '#7a7260',
    '--cg-accent': '#9a3412',
    '--cg-accent-soft': 'rgba(154, 52, 18, 0.12)',
    '--cg-range-bg': 'rgba(154, 52, 18, 0.08)',
    '--cg-success': '#3f6212',
    '--cg-danger': '#b91c1c',
    '--cg-warning': '#b45309',
    '--cg-flash-up': 'rgba(63, 98, 18, 0.2)',
    '--cg-flash-down': 'rgba(185, 28, 28, 0.18)',
    '--cg-shadow': '0 12px 32px rgba(60, 48, 20, 0.16)',
    '--cg-pin-shadow': 'rgba(60, 48, 20, 0.12)',
    '--cg-skeleton': 'rgba(60, 48, 20, 0.08)',
    '--cg-radius': '4px',
    '--cg-radius-sm': '3px',
  },
  'liquid-glass': {
    '--cg-bg': 'transparent',
    '--cg-root-bg': 'linear-gradient(135deg, rgba(255, 255, 255, 0.1), rgba(148, 163, 184, 0.04))',
    '--cg-surface': 'rgba(15, 23, 42, 0.42)',
    '--cg-surface-elevated': 'rgba(22, 31, 52, 0.92)',
    '--cg-header-bg': 'rgba(15, 23, 42, 0.62)',
    '--cg-row-hover': 'rgba(56, 189, 248, 0.1)',
    '--cg-row-stripe': 'rgba(255, 255, 255, 0.025)',
    '--cg-row-selected': 'rgba(56, 189, 248, 0.2)',
    '--cg-group-bg': 'rgba(56, 189, 248, 0.09)',
    '--cg-pinned-bg': 'rgba(15, 23, 42, 0.86)',
    '--cg-border': 'rgba(255, 255, 255, 0.12)',
    '--cg-border-strong': 'rgba(255, 255, 255, 0.24)',
    '--cg-text': '#f8fafc',
    '--cg-text-muted': '#c3cedd',
    '--cg-accent': '#38bdf8',
    '--cg-accent-contrast': '#04121c',
    '--cg-accent-soft': 'rgba(56, 189, 248, 0.22)',
    '--cg-range-bg': 'rgba(56, 189, 248, 0.16)',
    '--cg-shadow': '0 20px 50px rgba(0, 0, 0, 0.4)',
    '--cg-backdrop': 'blur(22px) saturate(160%)',
  },
  'compact-terminal': {
    '--cg-font-family': 'var(--cg-font-mono)',
    '--cg-font-size': '11.5px',
    '--cg-header-height': '30px',
    '--cg-radius': '4px',
    '--cg-radius-sm': '3px',
    '--cg-cell-padding': '8px',
    '--cg-bg': '#050608',
    '--cg-surface': '#0a0c10',
    '--cg-surface-elevated': '#11141a',
    '--cg-header-bg': '#0a0c10',
    '--cg-row-hover': '#11130f',
    '--cg-row-stripe': '#07080b',
    '--cg-row-selected': '#1d1806',
    '--cg-group-bg': '#0e0f0c',
    '--cg-pinned-bg': '#07080a',
    '--cg-border': '#1a1c1f',
    '--cg-border-strong': '#2c2a22',
    '--cg-text': '#e8eaed',
    '--cg-text-muted': '#858b94',
    '--cg-accent': '#f5a524',
    '--cg-accent-contrast': '#140d00',
    '--cg-accent-soft': 'rgba(245, 165, 36, 0.18)',
    '--cg-range-bg': 'rgba(245, 165, 36, 0.12)',
  },
  'high-contrast': {
    '--cg-bg': '#000000',
    '--cg-surface': '#000000',
    '--cg-surface-elevated': '#0a0a0a',
    '--cg-header-bg': '#000000',
    '--cg-row-hover': '#1c1c00',
    '--cg-row-stripe': '#000000',
    '--cg-row-selected': '#002b5c',
    '--cg-group-bg': '#101010',
    '--cg-pinned-bg': '#000000',
    '--cg-border': '#ffffff',
    '--cg-border-strong': '#ffffff',
    '--cg-text': '#ffffff',
    '--cg-text-muted': '#e5e5e5',
    '--cg-accent': '#ffff00',
    '--cg-accent-contrast': '#000000',
    '--cg-accent-soft': 'rgba(255, 255, 0, 0.28)',
    '--cg-range-bg': 'rgba(255, 255, 0, 0.2)',
    '--cg-skeleton': 'rgba(255, 255, 255, 0.3)',
  },
};

/** Groups follow docs/THEMING.md. */
const GROUPS: Array<{ title: string; vars: string[] }> = [
  {
    title: 'Typography and shape',
    vars: [
      '--cg-font-family',
      '--cg-font-mono',
      '--cg-font-size',
      '--cg-header-height',
      '--cg-radius',
      '--cg-radius-sm',
      '--cg-cell-padding',
    ],
  },
  {
    title: 'Surfaces',
    vars: [
      '--cg-bg',
      '--cg-root-bg',
      '--cg-surface',
      '--cg-surface-elevated',
      '--cg-header-bg',
      '--cg-pinned-bg',
      '--cg-group-bg',
      '--cg-row-stripe',
      '--cg-row-hover',
      '--cg-row-selected',
      '--cg-backdrop',
      '--cg-shadow',
      '--cg-pin-shadow',
      '--cg-skeleton',
    ],
  },
  {
    title: 'Lines and text',
    vars: ['--cg-border', '--cg-border-strong', '--cg-text', '--cg-text-muted'],
  },
  {
    title: 'Accent and state',
    vars: [
      '--cg-accent',
      '--cg-accent-contrast',
      '--cg-accent-soft',
      '--cg-range-bg',
      '--cg-success',
      '--cg-danger',
      '--cg-warning',
      '--cg-flash-up',
      '--cg-flash-down',
    ],
  },
];

type Rgba = [number, number, number, number];

function parseColour(input: string): Rgba | null {
  const v = input.trim().toLowerCase();
  if (v === 'transparent') return [0, 0, 0, 0];
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (m) {
    const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(v);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [Number(m[1]), Number(m[2]), Number(m[3]), a];
  }
  return null;
}

function over(fg: Rgba, bg: Rgba): Rgba {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

function luminance([r, g, b]: Rgba): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(fg: Rgba, bg: Rgba): number {
  const a = luminance(over(fg, bg));
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const PAIRS: Array<{ label: string; fg: string; bg: string }> = [
  { label: 'Text on background', fg: '--cg-text', bg: '--cg-bg' },
  { label: 'Text on surface', fg: '--cg-text', bg: '--cg-surface' },
  { label: 'Muted text on background', fg: '--cg-text-muted', bg: '--cg-bg' },
  { label: 'Muted text on header', fg: '--cg-text-muted', bg: '--cg-header-bg' },
  { label: 'Button text on accent', fg: '--cg-accent-contrast', bg: '--cg-accent' },
];

const AA = 4.5;
const HEX6 = /^#[0-9a-f]{6}$/i;

// snippet:start
const toCss = (vars: Vars) =>
  `.my-grid {\n${Object.entries(vars)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join('\n')}\n}`;
// snippet:end

const toObject = (vars: Vars, theme: CobaltGridTheme) =>
  `// <CobaltGrid theme="${theme}" style={gridStyle} />\nconst gridStyle = {\n${Object.entries(vars)
    .map(([k, v]) => `  '${k}': ${JSON.stringify(v)},`)
    .join('\n')}\n} as CSSProperties;`;

export const ThemeBuilderDemo: React.FC = () => {
  const [theme, setTheme] = useState<CobaltGridTheme>('obsidian');
  const [edits, setEdits] = useState<Vars>({});
  const [copied, setCopied] = useState<'css' | 'object' | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resolved = useMemo<Vars>(() => ({ ...BASE, ...OVERRIDES[theme] }), [theme]);
  const value = (name: string) => edits[name] ?? resolved[name];

  const gridStyle = useMemo(() => edits as React.CSSProperties, [edits]);

  const checks = useMemo(
    () =>
      PAIRS.map((p) => {
        const bg = parseColour(edits[p.bg] ?? resolved[p.bg]);
        const fg = parseColour(edits[p.fg] ?? resolved[p.fg]);
        if (!bg || !fg) return { ...p, ratio: null, note: 'Not a plain colour' };
        if (bg[3] < 1) return { ...p, ratio: null, note: 'Translucent, depends on what is behind' };
        return { ...p, ratio: contrast(fg, bg), note: '' };
      }),
    [edits, resolved]
  );
  const failing = checks.filter((c) => c.ratio !== null && c.ratio < AA);

  const cssText = useMemo(() => toCss(edits), [edits]);
  const objectText = useMemo(() => toObject(edits, theme), [edits, theme]);
  const hasEdits = Object.keys(edits).length > 0;

  const setVar = (name: string, next: string) =>
    setEdits((prev) => {
      const out = { ...prev };
      if (next === resolved[name]) delete out[name];
      else out[name] = next;
      return out;
    });

  const pickTheme = (id: CobaltGridTheme) => {
    setTheme(id);
    setEdits({});
  };

  const copy = useCallback((kind: 'css' | 'object', text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(kind);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(null), 1500);
    });
  }, []);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    []
  );

  return (
    <div>
      <div className="demo-card">
        <div className="demo-header">
          <div>
            <h2>Theme builder</h2>
            <p>
              Start from a built-in theme, then edit its public CSS variables. Changes reach the grid
              through the <code>style</code> prop as you type. Picking another theme clears your edits.
            </p>
          </div>
        </div>
        <div className="controls-bar">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`ctrl-btn ${theme === t.id ? 'active' : ''}`}
              aria-pressed={theme === t.id}
              onClick={() => pickTheme(t.id)}
            >
              {t.label}
            </button>
          ))}
          <button type="button" className="ctrl-btn" disabled={!hasEdits} onClick={() => setEdits({})}>
            Reset edits
          </button>
        </div>
      </div>

      <div className="builder-layout">
        <div className="demo-card builder-preview">
          <div className={theme === 'liquid-glass' ? 'glass-stage' : undefined}>
            {/* snippet:start */}
            <CobaltGrid<TeamRow>
              theme={theme}
              rows={ROWS}
              columns={COLUMNS}
              style={gridStyle}
              height={460}
              showStatusBar
            />
            {/* snippet:end */}
          </div>

          <div className="builder-contrast" role="status" aria-live="polite">
            <h3>WCAG contrast</h3>
            {failing.length > 0 ? (
              <p className="builder-warn">
                {failing.length === 1 ? '1 pair is' : `${failing.length} pairs are`} below the AA
                minimum of {AA}:1 for body text.
              </p>
            ) : (
              <p className="builder-ok">Every pair that can be measured meets AA ({AA}:1).</p>
            )}
            <ul>
              {checks.map((c) => (
                <li key={c.label}>
                  <span>{c.label}</span>
                  {c.ratio === null ? (
                    <span className="builder-note">{c.note}</span>
                  ) : (
                    <span className={c.ratio < AA ? 'builder-warn' : 'builder-ok'}>
                      {c.ratio.toFixed(2)}:1 {c.ratio < AA ? 'Fails AA' : c.ratio >= 7 ? 'AAA' : 'AA'}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="demo-card builder-controls">
          {GROUPS.map((g) => (
            <fieldset key={g.title}>
              <legend>{g.title}</legend>
              {g.vars.map((name) => {
                const v = value(name);
                return (
                  <div key={name} className="builder-row">
                    <label htmlFor={`tb${name}`}>
                      <code>{name}</code>
                      {edits[name] !== undefined && <span className="builder-dot" title="Edited" />}
                    </label>
                    <div className="builder-inputs">
                      {HEX6.test(v) && (
                        <input
                          type="color"
                          value={v}
                          aria-label={`${name} colour picker`}
                          onChange={(e) => setVar(name, e.target.value)}
                        />
                      )}
                      <input
                        id={`tb${name}`}
                        type="text"
                        value={v}
                        spellCheck={false}
                        onChange={(e) => setVar(name, e.target.value)}
                      />
                    </div>
                  </div>
                );
              })}
            </fieldset>
          ))}
        </div>
      </div>

      <div className="split-grid" style={{ marginTop: 16 }}>
        <div className="demo-card">
          <div className="demo-header">
            <div>
              <h2>CSS block</h2>
              <p>Only the variables you changed. Put them on the grid class and pass the same theme.</p>
            </div>
            <button type="button" className="ctrl-btn" disabled={!hasEdits} onClick={() => copy('css', cssText)}>
              {copied === 'css' ? 'Copied' : 'Copy CSS'}
            </button>
          </div>
          <pre className="code-box" tabIndex={0}>
            <code>{hasEdits ? cssText : '/* No edits yet. Change a control. */'}</code>
          </pre>
        </div>
        <div className="demo-card">
          <div className="demo-header">
            <div>
              <h2>Style object</h2>
              <p>The exact object the grid above receives as its style prop.</p>
            </div>
            <button
              type="button"
              className="ctrl-btn"
              disabled={!hasEdits}
              onClick={() => copy('object', objectText)}
            >
              {copied === 'object' ? 'Copied' : 'Copy object'}
            </button>
          </div>
          <pre className="code-box" tabIndex={0}>
            <code>{hasEdits ? objectText : '// No edits yet. Change a control.'}</code>
          </pre>
        </div>
      </div>
    </div>
  );
};
