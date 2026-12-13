import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import { Dirty } from '../contracts/view.js';
import { isInteractive } from './cell-nodes.js';

// What an app adds to a cell from its column or from the sheet tools: the column's `cellClass`, `cellStyle` and `tooltip`, the style
// of conditional formats, and the note of a cell. The grid's own classes and style win over the app's, as they do in the React body.

const kebab = (name: string): string => (name.startsWith('--') ? name : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/^(webkit|moz|ms)-/, '-$1-'));

type Decor = { cellClass?: string | ((value: unknown, row: unknown) => string); cellStyle?: (value: unknown, row: unknown) => Record<string, string | number> | undefined; tooltip?: (value: unknown, row: unknown) => string | undefined };

export const cellDecor: RenderFeature<never> = {
  id: 'cellDecor',
  part: 'cellDecor',
  cssParts: [],
  deps: Dirty.DATA | Dirty.COLUMNS | Dirty.OPTIONS,
  needed: (options, state) => options.sheetCells !== undefined || state.visibleColumns.some((c) => Boolean((c as Decor).cellClass || (c as Decor).cellStyle || (c as Decor).tooltip)),
  install(ctx): FeatureHooks<never> {
    return {
      cellModel(m, p) {
        const col = p.column as Decor;
        const interactive = isInteractive(m.attrs);
        const sheet = interactive ? ctx.options().sheetCells : undefined;
        if (!col.cellClass && !col.cellStyle && !col.tooltip && !sheet) return '';
        if (col.cellClass) {
          const extra = typeof col.cellClass === 'function' ? col.cellClass(p.value, p.row) : col.cellClass;
          if (extra) m.cls.push(extra);
        }
        const user = col.cellStyle?.(p.value, p.row);
        const rule = sheet?.format(p.row, p.column);
        for (const from of [rule, user]) {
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
