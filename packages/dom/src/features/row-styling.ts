import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import { Dirty } from '../contracts/view.js';
import { kebab } from './cell-nodes.js';

// The class and style an app gives a row with `getRowClass` and `getRowStyle`, and the gap between rows. The grid's own row style
// (position, height, width) wins over the app's. A detail row gets nothing.

export const rowStyling: RenderFeature<never> = {
  id: 'rowStyling',
  part: 'rowStyling',
  cssParts: [],
  deps: Dirty.DATA | Dirty.ROWS | Dirty.OPTIONS,
  needed: (options) => Boolean(options.getRowClass || options.getRowStyle),
  install(ctx): FeatureHooks<never> {
    return {
      rowModel(m, row, ri) {
        if (row.kind === 'detail') return '';
        const { getRowClass, getRowStyle } = ctx.options();
        const made = getRowClass?.(row, ri) as string | string[] | null | false | undefined;
        const className = (Array.isArray(made) ? made.join(' ') : (made || '').toString()).trim();
        if (className) m.cls.push(className);
        const style = getRowStyle?.(row, ri);
        if (style) {
          for (const k of Object.keys(style)) {
            const name = kebab(k);
            if (m.style[name] === undefined) m.style[name] = style[k];
          }
        }
        return '';
      },
    };
  },
};

export const rowSpacing: RenderFeature<never> = {
  id: 'rowSpacing',
  part: 'rowSpacing',
  cssParts: [],
  deps: Dirty.ROWS | Dirty.OPTIONS,
  needed: (options) => (options.rowGap ?? 0) > 0,
  install(ctx): FeatureHooks<never> {
    return {
      // The rows are laid out a gap apart, so each row is drawn that much shorter than the space it takes
      rowModel(m) {
        const gap = ctx.options().rowGap ?? 0;
        if (gap > 0 && m.kind !== 'pinnedTop' && m.kind !== 'pinnedBottom') m.style.height = m.height - gap;
        return '';
      },
    };
  },
};
