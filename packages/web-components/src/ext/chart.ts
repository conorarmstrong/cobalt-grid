import { getCellValue, type ColumnDef, type ColumnFilter, type GridRow, type GridState } from '@cobalt-grid/core';
import { isNumericColumn } from '@cobalt-grid/core/internal';
import { applyFilters } from '@cobalt-grid/core/internal/lazy';
import {
  buildChartData, chartModel, downloadChartPng,
  type ChartAggregation, type ChartData, type ChartDatum, type ChartModel, type ChartTheme, type ChartType,
} from '@cobalt-grid/core/internal/charts';
import '../locale-late.js';
import { CHART_TYPES, CHART_TYPE_KEYS, drawChartSvg } from './chart-svg.js';
import { btn, h, select } from './h.js';
import type { ElementPart } from './host.js';
import type { ChartChangeDetail } from './types.js';

// Charts: the chart of the selected range, the charts made from models (`chartModels`, `createChart` and its kin), the builder that sets one
// up, and the cross filter. The maths and the data come from core, as the React grid's do, and `chart-svg.ts` draws them.

type Data = Record<string, unknown>;
type Rect = { r0: number; r1: number; c0: number; c1: number };

const AGGS: ChartAggregation[] = ['none', 'sum', 'avg', 'count', 'min', 'max'];
const AGG_KEYS: Record<ChartAggregation, string> = { none: 'chartAggNone', sum: 'chartAggSum', avg: 'chartAggAvg', count: 'chartAggCount', min: 'chartAggMin', max: 'chartAggMax' };

const CSS = `
.cg-viewport{min-height:96px}
.cg-chart-stack{--cg-chart-1:var(--cg-accent);--cg-chart-2:#22c55e;--cg-chart-3:#38bdf8;--cg-chart-4:#f59e0b;--cg-chart-5:#ec4899;--cg-chart-6:#a855f7;--cg-chart-7:#14b8a6;--cg-chart-8:#f97316;--cg-chart-font-family:inherit;--cg-chart-text:var(--cg-text);--cg-chart-muted:var(--cg-text-muted);--cg-chart-grid:var(--cg-border);--cg-chart-axis:var(--cg-border-strong);--cg-chart-bg:var(--cg-surface);--cg-chart-positive:var(--cg-success,#16a34a);--cg-chart-negative:var(--cg-danger,#dc2626);display:flex;flex-direction:column;flex:none;max-height:40%;overflow:auto;font-size:12px}
:host([theme="alpine"]) .cg-chart-stack{--cg-chart-2:#1ca44e;--cg-chart-3:#2d97c6;--cg-chart-4:#c47e09;--cg-chart-7:#11a090;--cg-chart-8:#e56a14}:host([theme="paper"]) .cg-chart-stack{--cg-chart-2:#1b9e4b;--cg-chart-3:#2c93c1;--cg-chart-4:#bf7b09;--cg-chart-7:#119b8b;--cg-chart-8:#de6614}@media (prefers-color-scheme:light){:host([theme="auto"]) .cg-chart-stack{--cg-chart-2:#1ca44e;--cg-chart-3:#2d97c6;--cg-chart-4:#c47e09;--cg-chart-7:#11a090;--cg-chart-8:#e56a14}}
.cg-chart-stack[hidden]{display:none}
.cg-chart-drawer{border-top:1px solid var(--cg-chart-axis);background:var(--cg-chart-bg);color:var(--cg-chart-text);font-family:var(--cg-chart-font-family);padding:12px 16px;flex:none}
.cg-chart-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px}
.cg-chart-head>div{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.cg-chart-head button.btn[aria-pressed=true],.cg-chart-head button.btn.cg-primary{background:var(--cg-accent);color:var(--cg-accent-contrast,#fff);border-color:var(--cg-accent)}
.cg-chart-badge{padding:1px 8px;border-radius:10px;border:1px solid var(--cg-border);font-size:11px}
.cg-chart-legend{display:flex;flex-wrap:wrap;gap:12px;list-style:none;margin:0 0 6px;padding:0}
.cg-chart-legend li{display:flex;align-items:center;gap:5px}
.cg-chart-legend i{width:10px;height:10px;border-radius:2px;display:inline-block}
.cg-chart-builder{display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:16px;border-top:1px solid var(--cg-chart-axis);background:var(--cg-chart-bg);color:var(--cg-chart-text);padding:12px 16px}
.cg-chart-builder-form{display:flex;flex-direction:column;gap:8px}
.cg-chart-field{display:flex;flex-direction:column;gap:3px}
.cg-chart-field select,.cg-chart-field input[type=text],.cg-chart-field input[type=number]{font:inherit;color:var(--cg-text);background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:3px 6px}
.cg-chart-series{border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);max-height:110px;overflow:auto;display:flex;flex-direction:column;gap:2px;padding:4px 8px}
.cg-chart-actions{display:flex;gap:6px}
.cg-chart-stack :focus-visible{outline:2px solid var(--cg-accent);outline-offset:1px}
@media (max-width:640px){.cg-chart-builder{grid-template-columns:1fr}}
`;

let seq = 0;
const give = (m: ChartModel): ChartModel => ({ ...m, id: m.id ?? `chart-${++seq}` });

/** The CSS variables a chart theme sets */
function themeVars(box: HTMLElement, theme: ChartTheme | undefined): void {
  if (!theme) return;
  theme.colors?.slice(0, 8).forEach((c, i) => box.style.setProperty(`--cg-chart-${i + 1}`, c));
  const map: Array<[keyof ChartTheme, string]> = [['fontFamily', 'font-family'], ['textColor', 'text'], ['mutedColor', 'muted'], ['gridColor', 'grid'], ['axisColor', 'axis'], ['background', 'bg'], ['positiveColor', 'positive'], ['negativeColor', 'negative']];
  for (const [k, v] of map) if (theme[k]) box.style.setProperty(`--cg-chart-${v}`, String(theme[k]));
}

const part: ElementPart = {
  install(cx) {
    cx.css(CSS);
    const t = (key: string, vars?: Record<string, string | number>): string => (cx.ctx.t as (k: string, v?: Record<string, string | number>) => string)(key, vars);
    const el = cx.el as unknown as { chartModels: ChartModel[] | undefined };
    // Models set as a property may have no id. They are given one once per array, so the same array gives the same models each time.
    const named = new WeakMap<ChartModel[], ChartModel[]>();
    const models = (): ChartModel[] => {
      const raw = cx.prop<ChartModel[]>('chartModels') ?? [];
      if (raw.every((m) => m.id !== undefined)) return raw;
      let out = named.get(raw);
      if (!out) named.set(raw, (out = raw.map(give)));
      return out;
    };
    /** The element in the grid that a draw marked with a key, which is not put in a selector as ids may hold anything */
    const marked = (k: string | undefined): HTMLElement | undefined => (k ? [...cx.root.querySelectorAll<HTMLElement>('[data-k]')].find((e) => e.dataset.k === k) : undefined);
    const state = (): GridState<Data> => cx.engine.getState() as GridState<Data>;
    const getValue = (r: number, c: number): unknown => cx.ctx.evaluateCell(r, c);
    const chartsOn = (): boolean => cx.el.hasAttribute('enable-charts');
    const locale = (): string | undefined => cx.el.getAttribute('locale') ?? undefined;

    const stack = cx.slot('footer');
    stack.classList.add('cg-chart-stack');
    stack.hidden = true;
    const drawers = h('div');
    const builderBox = h('div');
    stack.append(drawers, builderBox);

    // ---- the models
    // Controlled, the charts proposed since the app last set `chartModels`, which later changes build on until it does (or the task ends)
    let proposed: { list: ChartModel[]; from: ChartModel[] | undefined } | null = null;
    const current = (): ChartModel[] => (proposed && proposed.from === cx.prop<ChartModel[]>('chartModels') ? proposed.list : models());
    const commit = (next: ChartModel[], change: ChartChangeDetail['change']): void => {
      // With `controlled-chart-models` the change is proposed and the app applies it by setting `chartModels`
      if (!cx.el.hasAttribute('controlled-chart-models')) el.chartModels = next;
      else {
        const mine = (proposed = { list: next, from: cx.prop<ChartModel[]>('chartModels') });
        setTimeout(() => proposed === mine && (proposed = null));
      }
      cx.emit('cobalt-chart-change', { models: next, change });
    };
    const create = (model: ChartModel): ChartModel => {
      const made = give(model);
      commit([...current().filter((m) => m.id !== made.id), made], { type: 'created', id: made.id });
      return made;
    };
    const edit = (id: string, type: 'updated' | 'removed', map: (m: ChartModel) => ChartModel[]): boolean => {
      if (!current().some((m) => m.id === id)) return false;
      commit(current().flatMap((m) => (m.id === id ? map(m) : [m])), { type, id });
      return true;
    };
    const update = (id: string, changes: Partial<ChartModel>): boolean => edit(id, 'updated', (m) => [{ ...m, ...changes, id }]);
    const remove = (id: string): boolean => {
      selections.delete(id);
      return edit(id, 'removed', () => []);
    };

    // The models are part of the engine's saved state, so `serializeState` and `persistState` have them, and `restoreState` sets them
    let synced: unknown;
    let first = true;
    const syncState = (): void => {
      const e = cx.engine as unknown as { getStateExtra(k: string): unknown; setStateExtra(k: string, v: unknown): void };
      // Models the app set while the part was away win over the ones the engine kept
      if (first && models().length > 0) e.setStateExtra('chartModels', (synced = models()));
      first = false;
      const saved = e.getStateExtra('chartModels');
      if (saved !== synced) {
        synced = saved;
        if (saved) {
          const restored = (JSON.parse(JSON.stringify(Array.isArray(saved) ? saved.filter((m) => typeof m?.type === 'string') : [])) as ChartModel[]).map(give);
          if (cx.el.hasAttribute('controlled-chart-models')) cx.emit('cobalt-chart-change', { models: restored, change: { type: 'restored' } });
          else el.chartModels = restored;
        }
      } else if ((models().length > 0 ? models() : undefined) !== saved) e.setStateExtra('chartModels', (synced = models().length > 0 ? models() : undefined));
    };

    // ---- what is open
    const range = { open: false, type: 'bar' as ChartType };
    let builder: string | null = null;
    interface Selection { index: number; colKey: string; value: unknown }
    const selections = new Map<string, Selection>();
    const hoverBadges = new Set<HTMLElement>();

    const rect = (): Rect | null => {
      const r = state().selectionRanges.at(-1);
      return r ? { r0: Math.min(r.start.rowIndex, r.end.rowIndex), r1: Math.max(r.start.rowIndex, r.end.rowIndex), c0: Math.min(r.start.colIndex, r.end.colIndex), c1: Math.max(r.start.colIndex, r.end.colIndex) } : null;
    };

    /** One chart with its heading, type buttons and legend */
    const drawer = (o: {
      key: string; data: ChartDatum[]; series: ChartData['series']; format?: ChartData['format']; type: ChartType; model?: ChartModel;
      truncated?: boolean; selectedIndex?: number | null; onPick?: (i: number, d: ChartDatum) => void; onClear?: () => void; onSettings: () => void; onType: (t: ChartType) => void; onClose: () => void;
    }): HTMLElement => {
      const title = o.model?.title ?? t('chartTitle');
      const box = h('div', { class: 'cg-chart-drawer', 'data-chart': o.key });
      themeVars(box, o.model?.theme);
      const badge = h('span', { class: 'cg-chart-badge', hidden: true });
      const key = (name: string): Record<string, string> => ({ 'data-k': `${o.key}:${name}` });
      const left = h('div', {}, h('strong', {}, title), badge);
      if (o.selectedIndex !== null && o.selectedIndex !== undefined && o.onClear) left.append(btn(t('chartClearFilter'), o.onClear, { class: 'btn cg-primary', ...key('clear') }));
      const right = h('div');
      for (const c of CHART_TYPES) right.append(btn(t(CHART_TYPE_KEYS[c]), () => o.onType(c), { 'aria-pressed': o.type === c, ...key(`type-${c}`) }));
      right.append(btn(t('chartSettings'), o.onSettings, key('settings')));
      const download = btn(t('chartDownload'), () => void downloadChartPng(box.querySelector('svg') as unknown as SVGSVGElement, title), { disabled: o.data.length === 0, ...key('download') });
      right.append(download, btn('✕', o.onClose, { 'aria-label': t('chartClose'), title: t('chartClose'), ...key('close') }));
      box.append(h('div', { class: 'cg-chart-head' }, left, right));
      const multi = o.series.length > 1;
      if (multi && !['pie', 'donut', 'treemap', 'waterfall', 'histogram'].includes(o.type)) {
        const legend = h('ul', { class: 'cg-chart-legend', 'aria-label': t('chartLegend') });
        o.series.forEach((s, si) => legend.append(h('li', {}, h('i', { style: `background:var(--cg-chart-${(si % 8) + 1})`, 'aria-hidden': 'true' }), s.name)));
        box.append(legend);
      }
      hoverBadges.add(badge);
      box.append(drawChartSvg({
        data: o.data, series: multi ? o.series : undefined, type: o.type, title, locale: locale(), formatValue: o.format, height: o.model?.height, fontSize: o.model?.theme?.fontSize,
        timeAxis: o.model?.timeAxis, bins: o.model?.bins, selectedIndex: o.selectedIndex ?? null, onPointClick: o.onPick, t,
        onHover: (text) => {
          badge.hidden = text === null;
          badge.textContent = text ?? '';
        },
      }));
      if (o.truncated) box.append(h('p', { class: 'cg-chart-note', role: 'status' }, t('chartTruncated')));
      return box;
    };

    /** The chart a model makes. A point picked sets a filter on the grid, and the chart reads the rows that pass every filter but that one. */
    const modelDrawer = (model: ChartModel): HTMLElement => {
      const s = state();
      const id = model.id as string;
      let sel = selections.get(id);
      const active = sel !== undefined && s.filters.some((f) => f.colKey === sel!.colKey && f.operator === 'equals' && f.value === sel!.value);
      if (sel && !active) {
        selections.delete(id);
        sel = undefined;
      }
      const own = sel !== undefined;
      const rows: GridRow<Data>[] = sel
        ? applyFilters(s.hiddenRowIds.size > 0 ? s.rawRows.filter((r) => !s.hiddenRowIds.has(r.id)) : s.rawRows, s.columns, s.filters.filter((f) => !(f.colKey === sel!.colKey && f.operator === 'equals' && f.value === sel!.value)), s.compoundFilter, s.quickSearch)
        : s.visibleRows;
      const cols = s.visibleColumns;
      const shown = buildChartData(model, rows, cols, own ? (r, c) => getCellValue(rows[r], cols[c]) : getValue, t as never);
      const filterKey = model.source === 'pivot' ? s.pivot.rowGroupColumns[0] : shown.categoryKey;
      const canFilter = model.crossFilter === true && filterKey !== undefined && model.type !== 'histogram';
      const clear = (): void => {
        const cur = selections.get(id);
        if (cur) cx.engine.setColumnFilter(null, cur.colKey);
        selections.delete(id);
      };
      return drawer({
        key: id, data: shown.data, series: shown.series, format: shown.format, truncated: shown.truncated, type: model.type, model,
        selectedIndex: sel ? sel.index : null,
        onPick: canFilter ? (index, d) => {
          const cur = selections.get(id);
          if (cur && cur.index === index) {
            cx.engine.setColumnFilter(null, cur.colKey);
            selections.delete(id);
            return;
          }
          const value = model.source === 'pivot' ? d.label : d.key;
          cx.engine.setColumnFilter({ colKey: filterKey, operator: 'equals', value } as ColumnFilter);
          selections.set(id, { index, colKey: filterKey as string, value });
        } : undefined,
        onClear: canFilter ? clear : undefined,
        onSettings: () => openBuilder(id),
        onType: (type) => void update(id, { type }),
        onClose: () => {
          clear();
          remove(id);
        },
      });
    };

    const draw = (): void => {
      syncState();
      hoverBadges.clear();
      const focus = (cx.root.activeElement as HTMLElement | null)?.dataset?.k;
      const s = state();
      const next: HTMLElement[] = [];
      if (range.open) {
        const points = chartModel(s.visibleRows, s.visibleColumns, rect(), getValue, t as never) ?? { data: [], series: [] };
        next.push(drawer({
          key: 'range', data: points.data, series: points.series, format: points.format, type: range.type,
          onSettings: () => openBuilder('new'), onType: (type) => { range.type = type; draw(); }, onClose: () => { range.open = false; sync(); draw(); },
        }));
      }
      for (const m of models()) next.push(modelDrawer(m));
      drawers.replaceChildren(...next);
      stack.hidden = next.length === 0 && builder === null;
      marked(focus)?.focus();
    };

    // ---- the builder
    function openBuilder(id: string): void {
      builder = id;
      const existing = id === 'new' ? undefined : models().find((m) => m.id === id);
      let draft: ChartModel = existing ? { ...existing } : { type: 'bar', aggregation: 'sum' };
      const s = state();
      const pivotOn = s.pivot.enabled && s.visibleColumns.some((c) => c.key.startsWith('pivot::'));
      const form = h('div', { class: 'cg-chart-builder-form' }, h('strong', {}, t('chartBuilder')));
      const preview = h('div', { 'aria-live': 'polite' });
      const body = h('div', { class: 'cg-chart-builder', role: 'group', 'aria-label': t('chartBuilder') }, form, preview);
      const redrawPreview = (): void => {
        const cols = state().visibleColumns;
        const data = buildChartData(draft, state().visibleRows, cols, getValue, t as never);
        preview.replaceChildren(drawChartSvg({ data: data.data, series: data.series.length > 1 ? data.series : undefined, type: draft.type, title: draft.title ?? t('chartTitle'), locale: locale(), formatValue: data.format, height: 180, timeAxis: draft.timeAxis, bins: draft.bins, t }));
      };
      const build = (): void => {
        const pivot = draft.source === 'pivot';
        const cols = state().visibleColumns.filter((c: ColumnDef<Data>) => c.dataType !== 'actions' && c.dataType !== 'sparkline');
        const categories = cols.filter((c) => !isNumericColumn(c) && !c.key.startsWith('pivot::'));
        const numbers = cols.filter((c) => isNumericColumn(c) && (!pivot || (c.key.startsWith('pivot::') && !c.key.startsWith('pivot::TOTAL::'))));
        const category = draft.category ?? categories[0]?.key ?? '';
        const chosen = draft.series ?? (pivot ? numbers.map((c) => c.key) : numbers.slice(0, 1).map((c) => c.key));
        const dated = ['date', 'datetime'].includes(cols.find((c) => c.key === category)?.dataType ?? '');
        const set = (changes: Partial<ChartModel>, rebuild = false): void => {
          draft = { ...draft, ...changes };
          if (rebuild) build();
          redrawPreview();
        };
        const field = (label: string, control: HTMLElement): HTMLElement => {
          const id = `cg-cb-${label}`;
          control.id = id;
          return h('div', { class: 'cg-chart-field' }, h('label', { for: id }, label), control);
        };
        const check = (label: string, on: boolean, change: (v: boolean) => void): HTMLElement => {
          const box = h('input', { type: 'checkbox', checked: on });
          box.addEventListener('change', () => change(box.checked));
          return h('label', {}, box, ` ${label}`);
        };
        const keep = (cx.root.activeElement as HTMLElement | null)?.dataset?.k;
        form.replaceChildren(h('strong', {}, t('chartBuilder')));
        form.append(field(t('chartBuilderType'), select(CHART_TYPES.map((c) => [c, t(CHART_TYPE_KEYS[c])]), draft.type, t('chartBuilderType'), (v) => set({ type: v as ChartType }, true))));
        if (pivotOn) form.append(field(t('chartBuilderSource'), select([['rows', t('chartSourceRows')], ['pivot', t('chartSourcePivot')]], draft.source ?? 'rows', t('chartBuilderSource'), (v) => set({ source: v as 'rows' | 'pivot', category: undefined, series: undefined }, true))));
        const title = h('input', { type: 'text', value: draft.title ?? '' });
        title.addEventListener('input', () => set({ title: title.value || undefined }));
        form.append(field(t('chartBuilderTitle'), title));
        if (!pivot) form.append(field(t('chartBuilderCategory'), select(cols.map((c) => [c.key, c.title]), category, t('chartBuilderCategory'), (v) => set({ category: v }, true))));
        const fieldset = h('fieldset', { class: 'cg-chart-series' }, h('legend', {}, t('chartBuilderSeries')));
        for (const c of numbers) fieldset.append(check(c.title, chosen.includes(c.key), () => set({ series: chosen.includes(c.key) ? chosen.filter((k) => k !== c.key) : [...chosen, c.key].slice(0, 8) }, true)));
        form.append(fieldset);
        if (!pivot) form.append(field(t('chartBuilderAggregation'), select(AGGS.map((a) => [a, t(AGG_KEYS[a])]), draft.aggregation ?? 'none', t('chartBuilderAggregation'), (v) => set({ aggregation: v as ChartAggregation }))));
        if (dated && !pivot) form.append(check(t('chartTimeAxis'), draft.timeAxis === true, (v) => set({ timeAxis: v })));
        if (draft.type === 'histogram') {
          const bins = h('input', { type: 'number', min: 1, max: 200, step: 1, value: draft.bins ?? '', placeholder: t('chartAuto') });
          bins.addEventListener('input', () => set({ bins: bins.value === '' || !(Number(bins.value) >= 1) ? undefined : Math.min(200, Math.floor(Number(bins.value))) }));
          form.append(field(t('chartBins'), bins));
        }
        form.append(check(t('chartCrossFilter'), draft.crossFilter === true, (v) => set({ crossFilter: v })));
        form.append(h('div', { class: 'cg-chart-actions' },
          btn(existing ? t('chartApply') : t('chartAdd'), () => {
            const model: ChartModel = { ...draft, category: pivot ? undefined : category || undefined, series: chosen };
            if (existing) update(existing.id as string, model);
            else create(model);
            closeBuilder();
          }, { class: 'btn cg-primary', 'data-k': 'builder:apply' }),
          btn(t('chartCancel'), closeBuilder, { 'data-k': 'builder:cancel' })));
        marked(keep)?.focus();
      };
      build();
      redrawPreview();
      builderBox.replaceChildren(body);
      stack.hidden = false;
      form.querySelector<HTMLElement>('select')?.focus();
    }
    function closeBuilder(): void {
      builder = null;
      builderBox.replaceChildren();
      draw();
      cx.ctx.focusGrid();
    }

    // ---- the toolbar button and the cell menu, which `enable-charts` switches on
    let toggle: HTMLButtonElement | null = null;
    let bar: HTMLElement | undefined;
    const sync = (): void => {
      if (!chartsOn()) {
        toggle?.remove();
        toggle = null;
        return;
      }
      if (!toggle) {
        toggle = btn(t('chart'), () => {
          range.open = !range.open;
          sync();
          draw();
        }, { 'aria-pressed': false });
        (bar ??= cx.slot('toolbar')).append(toggle);
      }
      toggle.setAttribute('aria-pressed', String(range.open));
    };
    cx.menu((_p, defaults) => (chartsOn() ? [...defaults, { kind: 'separator' }, { label: t('chartRange'), onSelect: () => { range.open = true; sync(); draw(); } }] : defaults));
    sync();
    draw();

    let queued = false;
    let prev: unknown[] = [];
    return {
      update() {
        sync();
        draw();
      },
      render(s) {
        const key = [s.visibleRows, s.visibleColumns, s.filters, s.selectionRanges, s.pivot, s.version];
        if (key.every((v, i) => v === prev[i]) || (!range.open && models().length === 0) || queued) return;
        prev = key;
        queued = true;
        queueMicrotask(() => {
          queued = false;
          draw();
        });
      },
      methods: {
        createChart: create,
        updateChart: update,
        removeChart: remove,
        openChartBuilder: (id?: string) => openBuilder(id ?? 'new'),
      } as never,
    };
  },
};

export default part;
