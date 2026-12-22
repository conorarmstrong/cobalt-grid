import { cellFormatCss } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import { Dirty } from '../contracts/view.js';
import { isInteractive, kebab } from './cell-nodes.js';

// What an app adds to a cell from its column or from the sheet tools: the column's `cellClass`, `cellStyle` and `tooltip`, the style
// of conditional formats, the format the cell was given by hand or by an Excel file, and the note of a cell. The grid's own classes and style win over the app's.

type Decor = { cellClass?: string | ((value: unknown, row: unknown) => string); cellStyle?: (value: unknown, row: unknown) => Record<string, string | number> | undefined; tooltip?: (value: unknown, row: unknown) => string | undefined };

const places = new WeakMap<object, Record<string, string>>();
const ALIGN: Record<string, string> = { top: 'flex-start', middle: 'center', bottom: 'flex-end' };

/** A cell lays its text out with flex, so where the text goes is said in those terms */
function placed(css: Record<string, string>): Record<string, string> {
  let out = places.get(css);
  if (!out) {
    const { verticalAlign, whiteSpace: _, ...rest } = css;
    out = rest;
    if (css.textAlign) out.justifyContent = css.textAlign;
    if (verticalAlign) out.alignItems = ALIGN[verticalAlign];
    places.set(css, out);
  }
  return out;
}

export const cellDecor: RenderFeature<never> = {
  id: 'cellDecor',
  part: 'cellDecor',
  cssParts: [],
  deps: Dirty.DATA | Dirty.COLUMNS | Dirty.OPTIONS,
  needed: (options, state) => state.hasCellFormats === true || options.sheetCells !== undefined || state.visibleColumns.some((c) => Boolean((c as Decor).cellClass || (c as Decor).cellStyle || (c as Decor).tooltip)),
  install(ctx): FeatureHooks<never> {
    return {
      columns: (col) => ctx.engine.getState().hasCellFormats === true || ctx.options().sheetCells !== undefined || Boolean((col as Decor).cellClass || (col as Decor).cellStyle || (col as Decor).tooltip),
      cellModel(m, p) {
        const col = p.column as Decor;
        const interactive = isInteractive(m.attrs);
        const sheet = interactive ? ctx.options().sheetCells : undefined;
        const format = p.row.kind === 'group' ? undefined : p.row.formats?.[p.column.key];
        if (!col.cellClass && !col.cellStyle && !col.tooltip && !sheet && !format) return '';
        if (col.cellClass) {
          const extra = typeof col.cellClass === 'function' ? col.cellClass(p.value, p.row) : col.cellClass;
          if (extra) m.cls.push(extra);
        }
        const user = col.cellStyle?.(p.value, p.row);
        const rule = sheet?.format(p.row, p.column);
        const own = format && placed(cellFormatCss(format, true));
        if (format?.wrap) m.cls.push('cg-cell-wrap');
        for (const from of [rule, own, user]) {
          if (!from) continue;
          for (const k of Object.keys(from)) {
            const name = kebab(k);
            if (m.style[name] === undefined) m.style[name] = from[k];
          }
        }
        if (!m.attrs.title && col.tooltip) m.attrs.title = col.tooltip(p.value, p.row);
        const note = sheet?.note(p.row, p.column);
        if (note) {
          m.cls.push('cg-cell-note');
          m.attrs.title ??= note;
          m.attrs['aria-description'] = note;
        }
        return '';
      },
    };
  },
};
