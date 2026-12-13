import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '../components/CobaltGrid.js';
import { createTheme, type CobaltTheme, type CreateThemeOptions, type ThemeDensity } from './createTheme.js';
import { ICON_SET_NAMES, type IconSetName } from './iconSets.js';
import { AA_RATIO, CONTRAST_PAIRS, contrastRatio, parseColour } from './colour.js';
import { TOKEN_PART } from './parts.js';
import { BUILT_IN_THEME_NAMES, THEME_TITLES, THEME_TOKEN_NAMES, type ThemeTokenName, type ThemeTokens } from './tokens.generated.js';
import { themeToDtcg, themesToTokensStudio, themeFromTokens } from './tokenFiles.js';
import { GRID_DEFAULTS, createThemeCode, gridCode, gridPropsOf, tokenOverrides, type DesignerGridOptions } from './designerCode.js';
import type { ThemeDesignerProps } from './ThemeDesigner.js';

interface Row {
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
const SAMPLE_ROWS: Row[] = Array.from({ length: 30 }, (_, i) => ({
  id: i + 1,
  name: NAMES[i % NAMES.length],
  team: TEAMS[(i * 3) % TEAMS.length],
  status: STATUSES[(i * 7) % STATUSES.length],
  progress: (i * 37) % 101,
  budget: 12000 + ((i * 7919) % 90000),
  shipped: i % 4 === 0,
}));
const SAMPLE_COLUMNS: CobaltGridColumn<Row>[] = [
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

const GROUP_TITLES: Record<string, string> = { colours: 'Colours', typography: 'Typography', inputs: 'Control shape', density: 'Density' };
const GROUPS = (['colours', 'typography', 'inputs', 'density'] as const).map((part) => ({
  part,
  title: GROUP_TITLES[part],
  tokens: THEME_TOKEN_NAMES.filter((t) => TOKEN_PART[t] === part),
}));

const GRID_TOGGLES: Array<{ key: keyof DesignerGridOptions; label: string }> = [
  { key: 'showToolbar', label: 'Toolbar' },
  { key: 'showStatusBar', label: 'Status bar' },
  { key: 'showFormulaBar', label: 'Formula bar' },
  { key: 'showFloatingFilters', label: 'Floating filters' },
  { key: 'showGroupPanel', label: 'Group panel' },
  { key: 'enableRowSelection', label: 'Row selection' },
  { key: 'enableColumnTotals', label: 'Column totals' },
  { key: 'rowNumbers', label: 'Row numbers' },
  { key: 'showRowLines', label: 'Row lines' },
  { key: 'showColumnLines', label: 'Column lines' },
];

type Tab = 'theme' | 'grid' | 'export';
type Format = 'css' | 'code' | 'dtcg' | 'studio';

const FORMATS: Array<{ id: Format; label: string }> = [
  { id: 'css', label: 'CSS' },
  { id: 'code', label: 'createTheme code' },
  { id: 'dtcg', label: 'DTCG tokens' },
  { id: 'studio', label: 'Tokens Studio' },
];

const HEX6 = /^#[0-9a-f]{6}$/i;
const PX = /^(-?[\d.]+)px$/;

const ui = {
  // Its own background, so the system text colour always sits on its matching surface
  root: { display: 'grid', gap: 12, colorScheme: 'light dark', color: 'CanvasText', background: 'Canvas', padding: 12, borderRadius: 8, font: '13px/1.45 system-ui, sans-serif' } as React.CSSProperties,
  layout: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(280px, 380px)', gap: 12, alignItems: 'start' } as React.CSSProperties,
  panel: { border: '1px solid color-mix(in srgb, CanvasText 18%, transparent)', borderRadius: 8, padding: 12, background: 'Canvas', minWidth: 0 } as React.CSSProperties,
  bar: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } as React.CSSProperties,
  btn: (on = false): React.CSSProperties => ({
    font: 'inherit',
    padding: '4px 10px',
    borderRadius: 6,
    cursor: 'pointer',
    border: '1px solid color-mix(in srgb, CanvasText 28%, transparent)',
    background: on ? 'Highlight' : 'ButtonFace',
    color: on ? 'HighlightText' : 'ButtonText',
  }),
  field: { display: 'grid', gridTemplateColumns: '130px minmax(0, 1fr)', gap: 8, alignItems: 'center', padding: '2px 0' } as React.CSSProperties,
  input: { font: 'inherit', minWidth: 0, width: '100%', boxSizing: 'border-box', padding: '2px 6px' } as React.CSSProperties,
  code: { margin: 0, padding: 10, maxHeight: 320, overflow: 'auto', fontSize: 12, background: 'color-mix(in srgb, CanvasText 6%, transparent)', borderRadius: 6 } as React.CSSProperties,
  legend: { fontWeight: 650, fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.04em', padding: 0 } as React.CSSProperties,
  // An app's own code styles must not leave dark text on a dark box here
  codeText: { color: 'inherit', background: 'transparent' } as React.CSSProperties,
  warn: { color: '#b91c1c' } as React.CSSProperties,
  ok: { color: '#15803d' } as React.CSSProperties,
};

/** The designer. It is the lazily loaded body of `ThemeDesigner`. */
export default function ThemeDesignerView({ initial, rows, columns, height = 380, onChange, className, style }: ThemeDesignerProps) {
  const [opts, setOpts] = useState<CreateThemeOptions>({ base: 'obsidian', ...initial, tokens: undefined });
  const [overrides, setOverrides] = useState<Partial<ThemeTokens>>(initial?.tokens ?? {});
  const [grid, setGrid] = useState<DesignerGridOptions>(GRID_DEFAULTS);
  const uid = useId();
  const [tab, setTab] = useState<Tab>('theme');
  const [format, setFormat] = useState<Format>('css');
  const [importText, setImportText] = useState('');
  const [importNote, setImportNote] = useState('');
  const [copied, setCopied] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const options = useMemo<CreateThemeOptions>(() => ({ ...opts, ...(Object.keys(overrides).length ? { tokens: overrides } : {}) }), [opts, overrides]);
  const theme: CobaltTheme = useMemo(() => createTheme(options), [options]);
  const gridProps = useMemo(() => gridPropsOf(grid), [grid]);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    onChangeRef.current?.(theme, gridProps);
  }, [theme, gridProps]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const set = (patch: Partial<CreateThemeOptions>, clear = false) => {
    setOpts((o) => ({ ...o, ...patch }));
    if (clear) setOverrides({});
  };
  const setToken = (name: ThemeTokenName, value: string) => {
    const baseValue = createTheme({ ...opts }).tokens[name];
    setOverrides((o) => {
      const out = { ...o };
      if (value === baseValue) delete out[name];
      else out[name] = value;
      return out;
    });
  };

  const checks = CONTRAST_PAIRS.map((p) => {
    const fg = parseColour(theme.tokens[p.fg as ThemeTokenName]);
    const bg = parseColour(theme.tokens[p.bg as ThemeTokenName]);
    if (!fg || !bg) return { ...p, ratio: null as number | null, note: 'Not a plain colour' };
    if (bg[3] < 1) return { ...p, ratio: null as number | null, note: 'Translucent, depends on what is behind' };
    return { ...p, ratio: contrastRatio(fg, bg), note: '' };
  });
  const failing = checks.filter((c) => c.ratio !== null && c.ratio < AA_RATIO).length;

  const exported = useMemo(() => {
    if (tab !== 'export') return '';
    if (format === 'css') return theme.css('.my-grid');
    if (format === 'code') return `${createThemeCode(options)}\n// <CobaltGrid {...theme.props} />\n`;
    if (format === 'dtcg') return JSON.stringify(themeToDtcg(theme), null, 2);
    return JSON.stringify(themesToTokensStudio([theme]), null, 2);
  }, [tab, format, theme, options]);

  const copy = (id: string, text: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(id);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(''), 1500);
      })
      // A refused write (no permission, no focus) leaves the button as it was
      .catch(() => undefined);
  };

  const runImport = () => {
    try {
      const skipped: string[] = [];
      const t = themeFromTokens(importText, { onSkip: (p) => skipped.push(p) });
      const next: CreateThemeOptions = { base: t.base, name: t.name, density: t.density, icons: t.iconSet, rowHeight: t.rowHeight };
      setOpts(next);
      setOverrides(tokenOverrides(next, t.tokens));
      setImportNote(`Imported "${t.name}".${skipped.length ? ` Skipped ${skipped.length} token${skipped.length === 1 ? '' : 's'} it did not know.` : ''}`);
    } catch (e) {
      setImportNote(`Could not import: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const select = <V extends string>(label: string, value: V | undefined, values: readonly V[], on: (v: V | undefined) => void, names?: (v: V) => string, none?: string) => (
    <label style={ui.field}>
      <span>{label}</span>
      <select style={ui.input} value={value ?? ''} onChange={(e) => on((e.target.value || undefined) as V | undefined)}>
        {none !== undefined && <option value="">{none}</option>}
        {values.map((v) => (
          <option key={v} value={v}>
            {names ? names(v) : v}
          </option>
        ))}
      </select>
    </label>
  );

  const tokenRow = (name: ThemeTokenName) => {
    const v = theme.tokens[name];
    const px = PX.exec(v);
    return (
      <div key={name} style={ui.field}>
        <label htmlFor={`cgd-${name}`}>
          <code style={{ ...ui.codeText, fontSize: 11 }}>{name}</code>
          {overrides[name] !== undefined && <span title="Edited"> *</span>}
        </label>
        <div style={{ display: 'flex', gap: 4 }}>
          {HEX6.test(v) && <input type="color" value={v} aria-label={`${name} colour picker`} onChange={(e) => setToken(name, e.target.value)} />}
          {px && (
            <input
              type="number"
              style={{ ...ui.input, width: 70, flex: 'none' }}
              value={px[1]}
              aria-label={`${name} in pixels`}
              onChange={(e) => e.target.value !== '' && setToken(name, `${e.target.value}px`)}
            />
          )}
          <input id={`cgd-${name}`} type="text" style={ui.input} value={v} spellCheck={false} onChange={(e) => setToken(name, e.target.value)} />
        </div>
      </div>
    );
  };

  const tabs: Array<[Tab, string]> = [
    ['theme', 'Theme'],
    ['grid', 'Grid'],
    ['export', 'Export'],
  ];
  const tabId = (id: Tab) => `${uid}-tab-${id}`;
  const panelId = (id: Tab) => `${uid}-panel-${id}`;
  const onTabKey = (e: React.KeyboardEvent) => {
    const at = tabs.findIndex(([id]) => id === tab);
    const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length][0];
    setTab(next);
    document.getElementById(tabId(next))?.focus();
  };

  return (
    <div className={className} style={{ ...ui.root, ...style }}>
      <div style={ui.layout}>
        <div style={ui.panel}>
          <div style={theme.base === 'liquid-glass' ? { padding: 16, background: 'linear-gradient(135deg, #1e2a78, #0f5f6e 55%, #6b2a14)', borderRadius: 8 } : undefined}>
            <CobaltGrid<Row>
              {...theme.props}
              {...gridProps}
              rows={(rows as Row[] | undefined) ?? SAMPLE_ROWS}
              columns={(columns as CobaltGridColumn<Row>[] | undefined) ?? SAMPLE_COLUMNS}
              height={height}
            />
          </div>
          <div role="status" aria-live="polite" style={{ marginTop: 10 }}>
            <strong>WCAG contrast</strong>{' '}
            {failing > 0 ? (
              <span style={ui.warn}>
                {failing} pair{failing === 1 ? '' : 's'} below {AA_RATIO}:1.
              </span>
            ) : (
              <span style={ui.ok}>Every pair that can be measured meets AA ({AA_RATIO}:1).</span>
            )}
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {checks.map((c) => (
                <li key={c.label}>
                  {c.label}:{' '}
                  {c.ratio === null ? (
                    <span>{c.note}</span>
                  ) : (
                    <span style={c.ratio < AA_RATIO ? ui.warn : ui.ok}>
                      {c.ratio.toFixed(2)}:1 {c.ratio < AA_RATIO ? 'fails AA' : c.ratio >= 7 ? 'AAA' : 'AA'}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div style={{ ...ui.panel, maxHeight: height + 160, overflowY: 'auto' }}>
          <div role="tablist" aria-label="Designer" style={{ ...ui.bar, marginBottom: 10 }} onKeyDown={onTabKey}>
            {tabs.map(([id, label]) => (
              <button
                key={id}
                id={tabId(id)}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-controls={tab === id ? panelId(id) : undefined}
                tabIndex={tab === id ? 0 : -1}
                style={ui.btn(tab === id)}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'theme' && (
            <div role="tabpanel" id={panelId('theme')} aria-labelledby={tabId('theme')}>
              <fieldset style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
                <legend style={ui.legend}>Parts</legend>
                {select('Base theme', opts.base, BUILT_IN_THEME_NAMES, (v) => set({ base: v }, true), (v) => THEME_TITLES[v])}
                {select('Colours from', opts.colours, BUILT_IN_THEME_NAMES, (v) => set({ colours: v }, true), (v) => THEME_TITLES[v], 'Same as base')}
                {select('Controls from', opts.inputs, BUILT_IN_THEME_NAMES, (v) => set({ inputs: v }), (v) => THEME_TITLES[v], 'Same as base')}
                {select<IconSetName>('Icons', typeof opts.icons === 'string' ? opts.icons : undefined, ICON_SET_NAMES, (v) => set({ icons: v }), undefined, 'Built-in')}
                {select<ThemeDensity>('Density', opts.density, ['compact', 'default', 'comfortable'], (v) => set({ density: v }), undefined, 'Same as base')}
                <p style={{ margin: '4px 0 0', fontSize: 12, opacity: 0.75 }}>Changing the base or the colours clears edits to single tokens.</p>
              </fieldset>
              {GROUPS.map((g) => (
                <fieldset key={g.part} style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
                  <legend style={ui.legend}>{g.title}</legend>
                  {g.tokens.map(tokenRow)}
                </fieldset>
              ))}
              <button type="button" style={ui.btn()} disabled={!Object.keys(overrides).length} onClick={() => setOverrides({})}>
                Reset edits
              </button>
            </div>
          )}

          {tab === 'grid' && (
            <div role="tabpanel" id={panelId('grid')} aria-labelledby={tabId('grid')}>
              <fieldset style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
                <legend style={ui.legend}>Options</legend>
                {GRID_TOGGLES.map((o) => (
                  <label key={o.key} style={{ display: 'flex', gap: 8, padding: '2px 0' }}>
                    <input type="checkbox" checked={Boolean(grid[o.key])} onChange={(e) => setGrid((g) => ({ ...g, [o.key]: e.target.checked }))} />
                    {o.label}
                  </label>
                ))}
                <label style={ui.field}>
                  <span>Row stripes</span>
                  <select
                    style={ui.input}
                    value={grid.stripedRows === undefined ? '' : String(grid.stripedRows)}
                    onChange={(e) => setGrid((g) => ({ ...g, stripedRows: e.target.value === '' ? undefined : e.target.value === 'true' }))}
                  >
                    <option value="">Theme's own</option>
                    <option value="true">On</option>
                    <option value="false">Off</option>
                  </select>
                </label>
              </fieldset>
              <div style={{ ...ui.bar, justifyContent: 'space-between' }}>
                <strong>Props</strong>
                <button type="button" style={ui.btn()} onClick={() => copy('grid', gridCode(gridProps))}>
                  {copied === 'grid' ? 'Copied' : 'Copy props'}
                </button>
              </div>
              <pre style={ui.code} tabIndex={0}>
                <code style={ui.codeText}>{gridCode(gridProps)}</code>
              </pre>
            </div>
          )}

          {tab === 'export' && (
            <div role="tabpanel" id={panelId('export')} aria-labelledby={tabId('export')}>
              <div style={{ ...ui.bar, marginBottom: 8 }}>
                {FORMATS.map((f) => (
                  <button key={f.id} type="button" aria-pressed={format === f.id} style={ui.btn(format === f.id)} onClick={() => setFormat(f.id)}>
                    {f.label}
                  </button>
                ))}
                <button type="button" style={ui.btn()} onClick={() => copy('export', exported)}>
                  {copied === 'export' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre style={ui.code} tabIndex={0}>
                <code style={ui.codeText}>{exported}</code>
              </pre>
              <fieldset style={{ border: 0, padding: 0, margin: '12px 0 0' }}>
                <legend style={ui.legend}>Import tokens</legend>
                <textarea
                  aria-label="Token JSON"
                  style={{ ...ui.input, height: 80, fontFamily: 'monospace' }}
                  value={importText}
                  placeholder="Paste a DTCG or Tokens Studio file"
                  onChange={(e) => setImportText(e.target.value)}
                />
                <div style={ui.bar}>
                  <button type="button" style={ui.btn()} disabled={!importText.trim()} onClick={runImport}>
                    Import
                  </button>
                  <span role="status">{importNote}</span>
                </div>
              </fieldset>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
