import {
  colourScaleGradient, deletePivotLayout, getCellValue, getPivotLayoutNames, getPivotRecords, isCellEditable, loadPivotLayout, onPivotChanged, pivotFieldLabels, pivotHeatMap,
  pivotTreeMapLeaves, savePivotLayout,
  type AggregationFnName, type ColumnDef, type GridRow, type GridState, type PivotLayoutMode,
} from '@cobalt-grid/core';
import { exportPart } from '@cobalt-grid/core/internal';
import { layoutTreeMap } from '@cobalt-grid/core/internal/charts';
import {
  movePivotField, pivotAreaKeys, pivotAreaOf, pivotFields, pivotRecordText, readPivotRecordCell, setPivotAgg, setPivotFilterValues, PIVOT_AGGS, PIVOT_AREAS,
  type PivotArea,
} from '@cobalt-grid/core/internal/pivot-panel';
import { PIVOT_CSS } from '@cobalt-grid/dom/feature-css';
import '../locale-late.js';
import { btn, h, select } from './h.js';
import type { ElementPart, PartCx } from './host.js';
import { pivotSide } from './side-hosts.js';
import { openPop, type Pop } from './ui.js';

// The pivot tools of the element: the panel that picks the fields (`pivot-panel`), the switch in the toolbar (`enable-pivot-switch`), the tree
// map (`pivot-tree-map`), and the records behind a pivot cell (`pivot-drill-down` and `showPivotRecords`). The choices and the changes to the
// pivot come from core, as the React panel's do, and the pivot itself is the engine's, so this part only draws and sends changes in.

type Data = Record<string, unknown>;
type Pos = 'off' | 'top' | 'bottom' | 'left' | 'right';

const CSS = `${PIVOT_CSS}
.cg-viewport{min-height:96px}
.cg-pivot-host{flex:none;max-height:40%;overflow:auto;border-top:1px solid var(--cg-border)}
.cg-pivot-host[hidden]{display:none}
.cg-pivot-host .cg-pivot-panel{overflow:visible}
.cg-pivot-host select,.cg-pivot-host input[type=text],.cg-pop.cg-pivot-pop input,.cg-pop.cg-pivot-pop select{font:inherit}
.cg-pivot-drill .cg-pivot-drill-head .btn{flex:none}
.cg-pop.cg-pivot-pop{max-width:min(900px,calc(100vw - 16px));min-width:min(420px,calc(100vw - 16px));padding:0}
.cg-pivot-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.cg-pivot-treemap-box{flex:none;max-height:30%;padding:8px 12px;overflow:auto;border-top:1px solid var(--cg-border)}
.cg-pivot-treemap-box .cg-pivot-treemap{width:600px;max-width:100%;height:auto}
.cg-pivot-host .cg-pivot-options .cg-pivot-select{max-inline-size:240px}
.cg-pivot-treemap-cell{outline:none}
.cg-pivot-heat-bar{display:block;height:10px;border-radius:2px}
.cg-pivot-heat-nums{display:flex;justify-content:space-between;font-size:.85em;font-variant-numeric:tabular-nums}
`;
const AREA_TITLE: Record<PivotArea, string> = { rows: 'pivotRowGroups', columns: 'pivotColumnLabels', values: 'pivotValues', filters: 'pivotFilters' };
const POS_KEY: Record<Pos, string> = { off: 'pivotPosOff', top: 'pivotPosTop', bottom: 'pivotPosBottom', left: 'pivotPosLeft', right: 'pivotPosRight' };
const PALETTE = ['#2563eb', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#0d9488', '#ea580c', '#475569'];
const MAX_LABELS = 500;
const DRAG_TYPE = 'application/x-cobalt-pivot-field';
const NS = 'http://www.w3.org/2000/svg';

const part: ElementPart = {
  install(cx: PartCx) {
    cx.css(CSS);
    const t = (key: string, vars?: Record<string, string | number>): string => (cx.ctx.t as (k: string, v?: Record<string, string | number>) => string)(key, vars);
    const state = (): GridState<Data> => cx.engine.getState() as GridState<Data>;
    const has = (name: string): boolean => cx.el.hasAttribute(name);
    const locale = (): string | undefined => cx.el.getAttribute('locale') ?? undefined;
    const focusKey = (): string | undefined => (cx.root.activeElement as HTMLElement | null)?.dataset?.k;
    const refocus = (k: string | undefined): void => void (k && cx.root.querySelector<HTMLElement>(`[data-k="${k}"]`)?.focus());

    // ---- the switch in the toolbar
    let toggle: HTMLButtonElement | null = null;
    const syncSwitch = (s: GridState<Data>): void => {
      if (!has('enable-pivot-switch') || s.pivot.valueColumns.length === 0) {
        toggle?.remove();
        toggle = null;
        return;
      }
      if (!toggle) {
        toggle = btn(t('pivot'), () => cx.engine.setPivot({ enabled: !state().pivot.enabled }));
        cx.slot('toolbar').append(toggle);
      }
      toggle.setAttribute('aria-pressed', String(s.pivot.enabled));
    };

    // ---- the panel
    let host: HTMLElement | null = null;
    let announce = '';
    let nameDraft = '';
    let picked = '';
    let dragKey: string | null = null;
    let overArea: PivotArea | null = null;
    let stopLayouts: (() => void) | null = null;

    // The side bar may hold the panel in a box of its own. Then the panel is drawn there, and not under the grid.
    let own: HTMLElement | null = null;
    const drawPanel = (): void => {
      const sideEl = pivotSide.get(cx.el) ?? null;
      if (!has('pivot-panel') && !sideEl) {
        own?.remove();
        own = host = null;
        stopLayouts?.();
        stopLayouts = null;
        return;
      }
      if (dragKey) return;
      if (sideEl) {
        own?.remove();
        own = null;
        host = sideEl;
      } else {
        host = own ??= cx.slot('footer');
        host.classList.add('cg-pivot-host');
      }
      stopLayouts ??= onPivotChanged(cx.engine, () => drawPanel());
      const k = focusKey();
      const s = state();
      const pivot = s.pivot;
      const fields = pivotFields(s.columns);
      const byKey = new Map(fields.map((c) => [c.key, c] as const));
      const titleOf = (key: string): string => byKey.get(key)?.title ?? key;
      const areaName = (a: PivotArea): string => t(AREA_TITLE[a]);
      const move = (key: string, to: PivotArea | null, index?: number): void => {
        movePivotField(cx.engine, key, to, byKey.get(key), index);
        announce = to ? t('announcePivotMoved', { field: titleOf(key), area: areaName(to) }) : '';
      };
      const shift = (area: PivotArea, key: string, by: -1 | 1): void => {
        const keys = pivotAreaKeys(cx.engine.getState().pivot, area);
        const at = keys.indexOf(key);
        const to = at + by;
        if (at < 0 || to < 0 || to >= keys.length) return;
        move(key, area, to);
        // The button stays where the field went, so a keyboard user can keep moving it
        requestAnimationFrame(() => refocus(`${area}:${key}:${by === -1 ? 'up' : 'down'}`));
      };
      const drag = (li: HTMLElement, key: string): void => {
        li.draggable = true;
        li.addEventListener('dragstart', (e) => {
          dragKey = key;
          e.dataTransfer!.effectAllowed = 'move';
          e.dataTransfer!.setData(DRAG_TYPE, key);
          e.dataTransfer!.setData('text/plain', titleOf(key));
        });
        li.addEventListener('dragend', () => {
          dragKey = null;
          overArea = null;
          drawPanel();
        });
      };
      const drop = (area: PivotArea, index?: number) => (e: DragEvent): void => {
        const key = dragKey ?? e.dataTransfer?.getData(DRAG_TYPE);
        dragKey = null;
        overArea = null;
        if (!key || !byKey.has(key)) return;
        e.preventDefault();
        e.stopPropagation();
        move(key, area, index);
      };

      const panel = h('section', { class: 'cg-pivot-panel', 'aria-label': t('pivotPanelLabel') });
      const sw = h('input', { type: 'checkbox', role: 'switch', checked: pivot.enabled, 'data-k': 'switch' });
      sw.addEventListener('change', () => cx.engine.setPivot({ enabled: sw.checked }));
      panel.append(h('label', { class: 'cg-pivot-switch' }, sw, h('span', {}, t('pivot'))));
      if (pivot.valueColumns.length === 0) panel.append(h('p', { class: 'cg-pivot-hint' }, t('pivotNeedsValue')));

      // Layout of the row labels, where the grand totals go, and the heat map with its key
      const options = h('div', { class: 'cg-pivot-options' });
      const pos = (id: string, value: Pos, list: Pos[], choose: (v: Pos) => void): [HTMLElement, HTMLElement] => [
        h('label', { for: `cg-pv-${id}` }, t(id === 'grow' ? 'pivotGrandRowLabel' : 'pivotGrandColumnLabel')),
        Object.assign(select(list.map((p) => [p, t(POS_KEY[p])]), value, t(id === 'grow' ? 'pivotGrandRowLabel' : 'pivotGrandColumnLabel'), (v) => choose(v as Pos), 'cg-pivot-select'), { id: `cg-pv-${id}` }),
      ];
      const layout = Object.assign(select([['compact', t('pivotLayoutCompact')], ['outline', t('pivotLayoutOutline')], ['tabular', t('pivotLayoutTabular')]], pivot.layout ?? 'tabular', t('pivotLayoutLabel'), (v) => cx.engine.setPivot({ layout: v as PivotLayoutMode }), 'cg-pivot-select'), { id: 'cg-pv-layout' });
      layout.dataset.k = 'layout';
      options.append(h('label', { for: 'cg-pv-layout' }, t('pivotLayoutLabel')), layout);
      options.append(...pos('grow', pivot.showGrandTotal === false ? 'off' : (pivot.grandTotalRow ?? 'bottom'), ['off', 'top', 'bottom'], (v) => cx.engine.setPivot(v === 'off' ? { showGrandTotal: false } : { showGrandTotal: true, grandTotalRow: v as 'top' | 'bottom' })));
      options.append(...pos('gcol', pivot.showRowTotals === false ? 'off' : (pivot.grandTotalColumn ?? 'right'), ['off', 'left', 'right'], (v) => cx.engine.setPivot(v === 'off' ? { showRowTotals: false } : { showRowTotals: true, grandTotalColumn: v as 'left' | 'right' })));
      const heatBox = h('input', { type: 'checkbox', checked: Boolean(pivot.heatMap), 'data-k': 'heat' });
      heatBox.addEventListener('change', () => cx.engine.setPivot({ heatMap: heatBox.checked ? true : undefined }));
      options.append(h('label', { class: 'cg-pivot-check' }, heatBox, h('span', {}, t('pivotHeatMap'))));
      const heat = pivot.heatMap ? pivotHeatMap(pivot, s.visibleColumns, s.processedRows) : null;
      if (heat) {
        const show = (n: number): string => String(Number(n.toPrecision(12)));
        const nums = [show(heat.domain.min), ...(heat.domain.mid !== undefined && heat.scale.colours.length === 3 ? [show(heat.domain.mid)] : []), show(heat.domain.max)];
        const legend = h('div', { class: 'cg-pivot-heat-legend cg-colour-legend', role: 'img', style: 'grid-column:1/-1;display:flex;flex-direction:column;gap:2px;min-width:120px', 'aria-label': `${t('pivotHeatLegend')}: ${nums.join(', ')}` },
          h('span', { 'aria-hidden': 'true', style: 'font-size:.85em' }, t('pivotHeatLegend')),
          h('span', { class: 'cg-pivot-heat-bar', 'aria-hidden': 'true', style: `background:${colourScaleGradient(heat.scale)}` }),
          h('span', { class: 'cg-pivot-heat-nums', 'aria-hidden': 'true' }, ...nums.map((n) => h('span', {}, n))));
        options.append(legend);
      }
      panel.append(options);

      // Every field, with an area to put it in
      panel.append(h('h3', { class: 'cg-pivot-title' }, t('pivotFields')));
      const all = h('ul', { class: 'cg-pivot-list', 'aria-label': t('pivotFields') });
      for (const col of fields) {
        const li = h('li', { class: 'cg-pivot-field' }, h('span', { class: 'cg-pivot-grip', 'aria-hidden': 'true' }, '⋮'), h('span', { class: 'cg-pivot-name' }, col.title));
        const sel = select([['', t('pivotAreaNone')], ...PIVOT_AREAS.map((a): [string, string] => [a, areaName(a)])], pivotAreaOf(pivot, col.key) ?? '', t('pivotAreaFor', { field: col.title }), (v) => move(col.key, (v || null) as PivotArea | null), 'cg-pivot-select');
        sel.dataset.k = `field:${col.key}`;
        li.append(sel);
        drag(li, col.key);
        all.append(li);
      }
      panel.append(all);

      // The four areas
      for (const area of PIVOT_AREAS) {
        const keys = pivotAreaKeys(pivot, area);
        const box = h('div', { class: `cg-pivot-area${overArea === area ? ' cg-pivot-area-over' : ''}`, role: 'group', 'aria-label': areaName(area) }, h('h3', { class: 'cg-pivot-title' }, areaName(area)));
        box.addEventListener('dragover', (e) => {
          if (!dragKey) return;
          e.preventDefault();
          e.dataTransfer!.dropEffect = 'move';
          box.classList.add('cg-pivot-area-over');
        });
        box.addEventListener('dragleave', (e) => {
          if (!box.contains(e.relatedTarget as Node | null)) box.classList.remove('cg-pivot-area-over');
        });
        box.addEventListener('drop', drop(area));
        if (keys.length === 0) box.append(h('p', { class: 'cg-pivot-empty' }, t('pivotEmptyArea')));
        else {
          const list = h('ul', { class: 'cg-pivot-list' });
          keys.forEach((key, i) => {
            const li = h('li', { class: 'cg-pivot-field', style: area === 'filters' ? 'flex-wrap:wrap' : undefined }, h('span', { class: 'cg-pivot-grip', 'aria-hidden': 'true' }, '⋮'), h('span', { class: 'cg-pivot-name' }, titleOf(key)));
            if (area === 'filters') li.append(filterValues(key));
            if (area === 'values') {
              const agg = select(PIVOT_AGGS.map(([fn, label]): [string, string] => [fn, t(label)]), pivot.valueColumns.find((v) => v.colKey === key)?.aggFunc ?? 'sum', t('pivotFunctionFor', { field: titleOf(key) }), (v) => setPivotAgg(cx.engine, key, v as AggregationFnName), 'cg-pivot-select');
              agg.dataset.k = `agg:${key}`;
              li.append(agg);
            }
            for (const [by, glyph, label] of [[-1, '↑', 'pivotMoveUp'], [1, '↓', 'pivotMoveDown']] as const) {
              const b = btn(glyph, () => shift(area, key, by), { 'aria-label': t(label, { field: titleOf(key) }), title: t(label, { field: titleOf(key) }), 'data-k': `${area}:${key}:${by === -1 ? 'up' : 'down'}`, disabled: by === -1 ? i === 0 : i === keys.length - 1 });
              li.append(b);
            }
            drag(li, key);
            li.addEventListener('drop', drop(area, i));
            list.append(li);
          });
          box.append(list);
        }
        panel.append(box);
      }

      // Saved layouts
      const names = getPivotLayoutNames(cx.engine);
      const chosen = names.includes(picked) ? picked : '';
      const nameInput = h('input', { type: 'text', class: 'cg-pivot-input', value: nameDraft, 'aria-label': t('pivotLayoutName'), placeholder: t('pivotLayoutName'), 'data-k': 'layout-name' });
      const saveBtn = btn(t('pivotLayoutSave'), () => {
        savePivotLayout(cx.engine, nameDraft.trim());
        picked = nameDraft.trim();
        nameDraft = '';
      }, { disabled: nameDraft.trim() === '', 'data-k': 'layout-save' });
      nameInput.addEventListener('input', () => {
        nameDraft = nameInput.value;
        saveBtn.disabled = nameDraft.trim() === '';
      });
      const pick = select([['', t('pivotLayoutChoose')], ...names.map((n): [string, string] => [n, n])], chosen, t('pivotSavedLayouts'), (v) => {
        picked = v;
        drawPanel();
      }, 'cg-pivot-select');
      pick.dataset.k = 'layout-pick';
      panel.append(h('div', { class: 'cg-pivot-layouts', role: 'group', 'aria-label': t('pivotSavedLayouts') },
        h('h3', { class: 'cg-pivot-title' }, t('pivotSavedLayouts')),
        h('div', { class: 'cg-pivot-row' }, nameInput, saveBtn),
        h('div', { class: 'cg-pivot-row' }, pick,
          btn(t('pivotLayoutLoad'), () => {
            loadPivotLayout(cx.engine, chosen);
            announce = chosen;
          }, { disabled: !chosen, 'data-k': 'layout-load' }),
          btn(t('pivotLayoutDelete'), () => void deletePivotLayout(cx.engine, chosen), { disabled: !chosen, 'data-k': 'layout-delete' }))));
      const exportBtn = btn(t('pivotExportXlsx'), () => void exportXlsx(exportBtn), { disabled: pivot.valueColumns.length === 0, 'data-k': 'export' });
      panel.append(exportBtn, h('div', { class: 'cg-pivot-sr', role: 'status', 'aria-live': 'polite' }, announce));
      host.replaceChildren(panel);
      refocus(k);
    };

    /** The labels of a report filter field, as checkboxes. Everything ticked is no filter. */
    const filterValues = (fieldKey: string): HTMLElement => {
      const s = state();
      const labels = pivotFieldLabels(s.rawRows, s.columns, fieldKey).slice(0, MAX_LABELS);
      const current = s.pivot.filters?.find((f) => f.colKey === fieldKey)?.values;
      const chosen = new Set(current ?? labels);
      const title = s.columns.find((c) => c.key === fieldKey)?.title ?? fieldKey;
      const set = (values: string[] | undefined): void => setPivotFilterValues(cx.engine, fieldKey, values);
      const row = (label: string, on: boolean, change: (v: boolean) => void, k: string): HTMLElement => {
        const box = h('input', { type: 'checkbox', checked: on, 'data-k': k });
        box.addEventListener('change', () => change(box.checked));
        return h('li', {}, h('label', {}, box, h('span', {}, label)));
      };
      const ul = h('ul', { class: 'cg-pivot-filter-values', 'aria-label': t('pivotFilterValuesFor', { field: title }) });
      ul.append(row(t('pivotFilterAll'), chosen.size === labels.length, (v) => set(v ? undefined : []), `fv:${fieldKey}:all`));
      for (const label of labels) {
        ul.append(row(label, chosen.has(label), (on) => {
          const next = new Set(chosen);
          if (on) next.add(label);
          else next.delete(label);
          set(next.size === labels.length ? undefined : labels.filter((l) => next.has(l)));
        }, `fv:${fieldKey}:${label}`));
      }
      return ul;
    };

    /** Writes the pivot as an Excel pivot table. The writer loads on the click. */
    const exportXlsx = async (button: HTMLButtonElement): Promise<void> => {
      button.disabled = true;
      try {
        // The rows of a filter that has not been applied yet are not the rows to write
        if (cx.engine.isLoadingParts() || cx.engine.getPartError()) await cx.engine.ready();
        const writer = exportPart.get() ?? (await exportPart.load());
        const s = cx.engine.getState();
        const { bytes } = writer.exportPivotToXlsx(cx.engine.getSelectAllRows() as never, s.columns as never, s.pivot, s.pivot.enabled ? { table: { columns: cx.engine.getPivotColumns() as never, rows: s.processedRows as never } } : {});
        const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        const a = h('a', { href: url, download: 'pivot.xlsx' });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (e) {
        cx.notify(e instanceof Error ? e.message : String(e));
      } finally {
        button.disabled = false;
      }
    };

    // ---- the tree map
    let mapBox: HTMLElement | null = null;
    const drawMap = (): void => {
      if (!has('pivot-tree-map')) {
        mapBox?.remove();
        mapBox = null;
        return;
      }
      if (!mapBox) {
        mapBox = cx.slot('footer');
        mapBox.className = 'cg-pivot-treemap-box';
      }
      const s = state();
      const pivot = s.pivot;
      const width = 600;
      const height = 320;
      const active = pivot.enabled && pivot.valueColumns.length > 0;
      const rects = active ? layoutTreeMap(pivotTreeMapLeaves(pivot, s.columns, cx.engine.getPivotColumns(), s.processedRows, 0), width, height) : [];
      if (rects.length === 0) {
        mapBox.replaceChildren(h('p', { class: 'cg-pivot-treemap-empty' }, t('pivotTreeMapEmpty')));
        return;
      }
      const vc = pivot.valueColumns[0];
      const valueName = vc.label ?? s.columns.find((c) => c.key === vc.colKey)?.title ?? vc.colKey;
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'cg-pivot-treemap');
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('width', String(width));
      svg.setAttribute('role', 'group');
      svg.setAttribute('aria-label', t('pivotTreeMapLabel', { value: valueName }));
      const make = <K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number | undefined>, text?: string): SVGElementTagNameMap[K] => {
        const e = document.createElementNS(NS, name);
        for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, String(v));
        if (text !== undefined) e.textContent = text;
        return e;
      };
      for (const r of rects) {
        const name = r.path[r.path.length - 1];
        const label = t('pivotTreeMapCell', { label: r.path.join(' / '), value: r.value.toLocaleString(locale()) });
        const colour = PALETTE[r.top % PALETTE.length];
        const g = make('g', { class: 'cg-pivot-treemap-cell', role: r.leaf ? 'button' : 'img', 'aria-label': label, tabindex: r.leaf ? 0 : undefined });
        if (r.leaf) {
          g.style.cursor = 'pointer';
          const send = (): void => cx.emit('cobalt-pivot-tree-map-click', { path: r.path });
          g.addEventListener('click', send);
          g.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              send();
            }
          });
        }
        g.append(make('title', {}, label), make('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: r.leaf ? colour : 'none', 'fill-opacity': r.leaf ? Math.max(0.55, 0.95 - r.depth * 0.12) : 1, stroke: r.leaf ? undefined : colour, 'stroke-width': r.leaf ? undefined : 1.5 }));
        if (r.w > 44 && r.h > 16) g.append(make('text', { x: r.x + 4, y: r.y + 12, fill: r.leaf ? '#fff' : colour }, name.length * 6.5 > r.w - 8 ? `${name.slice(0, Math.max(1, Math.floor((r.w - 8) / 6.5) - 1))}...` : name));
        svg.append(g);
      }
      mapBox.replaceChildren(svg);
    };

    // ---- the records behind a cell
    let layer: HTMLElement | null = null;
    let dialog: Pop | null = null;
    const showRecords = (records: GridRow<Data>[], title?: string): void => {
      dialog?.close();
      layer ??= cx.slot('popups');
      const ids = records.map((r) => r.id);
      const drafts = new Map<string, string>();
      const section = h('section', { class: 'cg-pivot-drill', role: 'dialog', 'aria-label': title ?? t('pivotDrillTitle') });
      const body = h('div');
      const close = (): void => dialog?.close();
      const cellKey = (id: unknown, key: string): string => `${String(id)}\u0001${key}`;
      const fill = (): void => {
        const s = state();
        const rows = ids.map((id) => cx.engine.getRowById(id)).filter((r): r is GridRow<Data> => r !== undefined);
        const cols = s.columns.filter((c: ColumnDef<Data>) => !c.hidden);
        if (rows.length === 0) {
          body.replaceChildren(h('p', { class: 'cg-pivot-empty' }, t('pivotDrillEmpty')));
          return;
        }
        const table = h('table', {}, h('thead', {}, h('tr', {}, ...cols.map((c) => h('th', { scope: 'col' }, c.title)))));
        const tbody = h('tbody');
        for (const row of rows) {
          const tr = h('tr');
          for (const c of cols) {
            const value = pivotRecordText(getCellValue(row, c));
            if (!isCellEditable(c, row, undefined, s.readOnly)) {
              tr.append(h('td', {}, value));
              continue;
            }
            const k = cellKey(row.id, c.key);
            const input = h('input', { value, 'aria-label': t('pivotDrillEditCell', { column: c.title, id: String(row.id) }) });
            const commit = (): void => {
              const draft = drafts.get(k);
              if (draft === undefined) return;
              const next = readPivotRecordCell(c, draft);
              if (next === undefined) {
                input.setAttribute('aria-invalid', 'true');
                return;
              }
              input.removeAttribute('aria-invalid');
              drafts.delete(k);
              if (pivotRecordText(next) !== pivotRecordText(getCellValue(row, c))) cx.engine.updateCell(row.id, c.key, next);
            };
            input.addEventListener('input', () => drafts.set(k, input.value));
            input.addEventListener('blur', commit);
            input.addEventListener('keydown', (e) => {
              if (e.key === 'Enter') commit();
              else if (e.key === 'Escape' && drafts.has(k)) {
                e.stopPropagation();
                drafts.delete(k);
                input.value = pivotRecordText(getCellValue(row, c));
                input.removeAttribute('aria-invalid');
              }
            });
            tr.append(h('td', {}, input));
          }
          tbody.append(tr);
        }
        table.append(tbody);
        body.replaceChildren(h('div', { class: 'cg-pivot-drill-scroll' }, table));
      };
      // An edit changes the data, and the table follows it. A cell being typed in keeps its text.
      const refresh = (): void => {
        const typing = cx.root.activeElement;
        if (typing instanceof HTMLInputElement && body.contains(typing)) {
          const s = state();
          const cols = s.columns.filter((c: ColumnDef<Data>) => !c.hidden);
          body.querySelectorAll('tbody tr').forEach((tr, ri) => {
            const row = cx.engine.getRowById(ids[ri]);
            tr.querySelectorAll('td').forEach((td, ci) => {
              const input = td.querySelector('input');
              const col = cols[ci];
              if (row && col && input && input !== typing && !drafts.has(cellKey(row.id, col.key))) input.value = pivotRecordText(getCellValue(row, col));
            });
          });
        } else fill();
      };
      section.append(h('div', { class: 'cg-pivot-drill-head' }, h('h3', { class: 'cg-pivot-title' }, `${title ?? t('pivotDrillTitle')} `, h('span', { class: 'cg-pivot-hint' }, t('pivotDrillCount', { count: records.length }))), btn(t('pivotDrillClose'), close, { 'data-k': 'drill-close' })), body);
      fill();
      const stop = cx.engine.subscribe(refresh);
      dialog = openPop(cx, layer, {
        at: { x: Math.max(8, (window.innerWidth || 1024) / 2 - 300), y: Math.max(8, (window.innerHeight || 768) / 6) },
        label: title ?? t('pivotDrillTitle'),
        content: section,
        outside: false,
        onClose: () => {
          stop();
          dialog = null;
          cx.ctx.focusGrid();
        },
      });
      dialog.el.classList.add('cg-pivot-pop');
    };

    cx.menu((p, defaults) => {
      const s = state();
      if (!has('pivot-drill-down') || !s.pivot.enabled || !p.row) return defaults;
      const column = s.visibleColumns[p.colIndex];
      if (!column) return defaults;
      const records = getPivotRecords(p.row as GridRow<Data>, column as ColumnDef<Data>);
      if (records.length === 0) return defaults;
      return [...defaults, { kind: 'separator' }, {
        label: t('pivotShowRecords'),
        onSelect: () => {
          cx.emit('cobalt-pivot-drill-down', { row: p.row, column, records });
          showRecords(records);
        },
      }];
    });

    const draw = (): void => {
      const s = state();
      syncSwitch(s);
      drawPanel();
      drawMap();
    };
    draw();
    let prev: unknown[] = [];
    return {
      update: draw,
      render(s) {
        const key = [s.pivot, s.columns, s.rawRows, s.processedRows, s.visibleColumns];
        if (key.every((v, i) => v === prev[i])) return;
        prev = key;
        draw();
      },
      methods: {
        showPivotRecords: (records: GridRow<Data>[], title?: string) => showRecords(records, title),
      } as never,
      dispose() {
        stopLayouts?.();
        dialog?.close();
      },
    };
  },
};

export default part;
