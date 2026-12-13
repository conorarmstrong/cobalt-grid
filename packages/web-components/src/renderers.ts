import './locale-late.js';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { el } from './dom.js';
import type { Translate } from './locale.js';

/** What a cell renderer is given. The same fields as the React grid's renderer params. */
export interface CellRendererParams<T = Record<string, unknown>> {
  value: unknown;
  formattedValue: string;
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
}

/**
 * Column definition with the element's renderer hooks.
 * `renderCell` returns text or a node, and `null` for an empty cell. `mountCell` lets a framework own the
 * cell: it is called whenever the cell shows new data, and `unmountCell` when the cell stops showing this
 * column, so the framework can free what it mounted.
 */
export type ElementColumn<T = Record<string, unknown>> = ColumnDef<T> & {
  renderCell?: (params: CellRendererParams<T>) => string | Node | null | undefined;
  mountCell?: (el: HTMLElement, params: CellRendererParams<T>) => void;
  unmountCell?: (el: HTMLElement) => void;
};

export type Drawer = 'mount' | 'render' | 'built-in' | null;

const BUILT_IN = new Set(['badge', 'progress', 'rating', 'sparkline', 'select']);

/** True for the data types the element draws itself. */
export function isBuiltIn<T>(col: ColumnDef<T>): boolean {
  return col.dataType !== undefined && BUILT_IN.has(col.dataType);
}

function empty(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

/** A short key for what a built-in renderer draws, so an unchanged cell is left alone. */
export function builtInKey<T>(col: ColumnDef<T>, value: unknown, formatted: string): string {
  if (col.dataType === 'sparkline') return Array.isArray(value) ? `s|${value.join(',')}` : 's|';
  return `${col.dataType}|${empty(value) ? '' : String(value)}|${formatted}`;
}

const SVG = 'http://www.w3.org/2000/svg';

function svg(name: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG, name);
  for (const k of Object.keys(attrs)) node.setAttribute(k, String(attrs[k]));
  return node;
}

/** The same micro-charts as the React grid's Sparkline, built with the DOM and no markup strings. */
function sparkline<T>(col: ColumnDef<T>, values: number[], label: string): SVGElement | null {
  const config = col.sparkline ?? { type: 'line' };
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return null;
  const width = 110;
  const height = 24;
  const pad = 2;
  const w = width - pad * 2;
  const h = height - pad * 2;
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min || 1;
  const color = config.color ?? 'var(--cg-accent, #6366f1)';
  const negColor = config.negativeColor ?? '#ef4444';
  const root = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label });
  if (config.type === 'bar' || config.type === 'winloss') {
    const barW = Math.max(2, w / values.length - 1.5);
    const midY = pad + h / 2;
    values.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      const x = pad + (i * w) / values.length;
      if (config.type === 'winloss') {
        const pos = v >= 0;
        root.appendChild(svg('rect', { x, y: pos ? pad : midY + 1, width: barW, height: h / 2 - 1, rx: 1, fill: pos ? color : negColor }));
        return;
      }
      const base = Math.min(0, min);
      const barH = Math.max(2, ((v - base) / (max - base || 1)) * h);
      root.appendChild(svg('rect', { x, y: pad + h - barH, width: barW, height: barH, rx: 1, fill: v < 0 ? negColor : color }));
    });
    return root;
  }
  const points: Array<{ x: number; y: number }> = [];
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    points.push({ x: pad + (values.length === 1 ? w / 2 : (i / (values.length - 1)) * w), y: pad + h - ((v - min) / span) * h });
  });
  const list = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`);
  if (config.type === 'area') {
    const d = `M ${points[0].x.toFixed(1)},${pad + h} L ${list.join(' L ')} L ${points[points.length - 1].x.toFixed(1)},${pad + h} Z`;
    root.appendChild(svg('path', { d, fill: color, 'fill-opacity': config.fillOpacity ?? 0.22 }));
  }
  root.appendChild(
    svg('polyline', { fill: 'none', stroke: color, 'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', points: list.join(' ') })
  );
  if (config.showPoints) for (const p of points) root.appendChild(svg('circle', { cx: p.x, cy: p.y, r: 2, fill: color }));
  return root;
}

/** Draws a built-in cell into `host`. Every string goes in as text, so data cannot add markup. */
export function fillBuiltIn<T>(host: HTMLElement, col: ColumnDef<T>, value: unknown, formatted: string, t: Translate): void {
  let node: Node | null = null;
  switch (col.dataType) {
    case 'sparkline':
      node = Array.isArray(value) && value.length > 0 ? sparkline(col, value as number[], t('sparklineLabel')) : null;
      break;
    case 'badge': {
      if (empty(value)) break;
      const opt = col.options?.find((o) => o.value === value);
      const badge = el('span', 'badge');
      if (opt?.color) badge.style.setProperty('--cg-badge-color', opt.color);
      badge.textContent = opt?.label ?? String(value);
      node = badge;
      break;
    }
    case 'select': {
      const opt = col.options?.find((o) => o.value === value);
      const text = el('span');
      text.textContent = opt?.label ?? formatted;
      node = text;
      break;
    }
    case 'progress': {
      if (empty(value)) break;
      const pct = Math.max(0, Math.min(100, Number(value) || 0));
      const bar = el('span', 'progress', { role: 'img', 'aria-label': `${pct}%` });
      const track = el('span', 'ptrack');
      const fill = el('span', 'pfill');
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      const label = el('span', 'plabel');
      label.textContent = `${pct}%`;
      bar.append(track, label);
      node = bar;
      break;
    }
    case 'rating': {
      if (empty(value)) break;
      const stars = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
      const rating = el('span', 'rating', { role: 'img', 'aria-label': t('ratingLabel', { n: stars }) });
      const on = el('span', 'ron');
      on.textContent = '★'.repeat(stars);
      const off = el('span', 'roff');
      off.textContent = '★'.repeat(5 - stars);
      rating.append(on, off);
      node = rating;
      break;
    }
  }
  if (node) host.replaceChildren(node);
  else host.replaceChildren();
}

/** Runs a column's `renderCell` into `host`. A string is text, a node is placed as it is. */
export function fillCustom<T>(host: HTMLElement, col: ColumnDef<T>, params: CellRendererParams<T>): boolean {
  const out = (col as ElementColumn<T>).renderCell?.(params);
  if (out === undefined) return false;
  if (out === null) host.replaceChildren();
  else if (typeof out === 'string') host.textContent = out;
  else host.replaceChildren(out);
  return true;
}

const KEPT = new Set(['width', 'height', 'top', 'left', 'right', 'position', 'inset-inline-start', 'inset-inline-end']);

function kebab(name: string): string {
  return name.includes('-') ? name : name.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

/** Applies a `cellStyle` result and removes what the last one set. Layout properties are left to the grid. */
export function applyCellStyle(node: HTMLElement, before: string[], style: Record<string, string | number> | undefined): string[] {
  const next: string[] = [];
  if (style) {
    for (const k of Object.keys(style)) {
      const prop = kebab(k);
      if (KEPT.has(prop)) continue;
      node.style.setProperty(prop, String(style[k]));
      next.push(prop);
    }
  }
  for (const prop of before) if (!next.includes(prop)) node.style.removeProperty(prop);
  return next;
}

/** Adds the short colour wash of `flashOnChange`. It removes itself. */
export function addFlash(node: HTMLElement, up: boolean): void {
  const mark = el('span', up ? 'flash fu' : 'flash fd', { 'aria-hidden': 'true' });
  node.appendChild(mark);
  setTimeout(() => mark.remove(), 900);
}

/** Styles for what this module draws. The element adds them when the module loads. */
export const RENDERER_CSS = `
.badge{--cg-badge-color:var(--cg-accent);display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;font-size:.85em;font-weight:600;color:color-mix(in srgb,var(--cg-badge-color) 70%,var(--cg-text));background:color-mix(in srgb,var(--cg-badge-color) 15%,transparent);overflow:hidden;text-overflow:ellipsis}
.progress{display:flex;align-items:center;gap:8px;width:100%}
.ptrack{flex:1;height:6px;background:var(--cg-border);border-radius:999px;overflow:hidden}
.pfill{display:block;height:100%;background:var(--cg-accent);border-radius:999px}
.plabel{min-width:32px;font-size:.85em;text-align:end;font-variant-numeric:tabular-nums;color:var(--cg-text-muted)}
.rating{letter-spacing:1px;font-size:.95em}.ron{color:var(--cg-warning)}.roff{color:var(--cg-border-strong)}
.cell>svg{flex:none}
.flash{position:absolute;inset:0;pointer-events:none;opacity:0;animation:cg-flash .9s ease-out}
.flash.fu{background:var(--cg-flash-up)}.flash.fd{background:var(--cg-flash-down)}
@keyframes cg-flash{0%{opacity:1}100%{opacity:0}}
`;
