import './locale-late.js';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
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
  /** For `rating` and `progress` columns: the stars or bar are set by a click, a drag or a key, with no editor */
  editInPlace?: boolean;
  /** The size of a `+` or `-` step in a progress cell with `editInPlace`. Default 10. */
  step?: number;
  /** Where the editor opens: in the cell, in a pop-up under it or in a dialog. Default `'cell'`. */
  editorPlacement?: 'cell' | 'popup' | 'dialog';
};

/** What `renderDetailRow` may return: text or a node to place, or a function that cleans up. */
export type DetailRenderer<T> = (row: GridRow<T>, el: HTMLElement) => string | Node | null | void | (() => void);

/** The cell being edited, and the key that opened it, when one did */
export interface EditingState {
  rowIndex: number;
  colIndex: number;
  initial?: string;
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

/** Draws a sparkline cell into `host`. */
export function fillSparkline<T>(host: HTMLElement, col: ColumnDef<T>, value: unknown, t: Translate): void {
  const node = Array.isArray(value) && value.length > 0 ? sparkline(col, value as number[], t('sparklineLabel')) : null;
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

/** Styles for what this module draws. The element adds them when the module loads. */
export const RENDERER_CSS = '.cg-cell svg{flex:none}';
