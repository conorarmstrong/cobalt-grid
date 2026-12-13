import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridColumn, type CobaltGridTheme } from '@cobalt-grid/react';
import { BASE_VARS, THEME_OVERRIDES, type ThemeVars } from './themeTokens.generated';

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

type Vars = ThemeVars;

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

  const resolved = useMemo<Vars>(() => ({ ...BASE_VARS, ...THEME_OVERRIDES[theme] }), [theme]);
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
