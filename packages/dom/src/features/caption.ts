import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';

/** Row captions: a line the app draws above or below the cells of a row, which makes the row taller */
export const captionFeature = <T>(): RenderFeature<T> => ({
  id: 'captions',
  part: 'rows',
  cssParts: [],
  deps: 2 | 1,
  needed: (o) => Boolean(o.caption),
  install(ctx): FeatureHooks<T> {
    return {
      rowModel(m, row, ri) {
        // Not on a pinned row, a group or a totals row
        if (m.kind === 'pinnedTop' || m.kind === 'pinnedBottom' || row.kind === 'group' || row.kind === 'detail' || row.total !== undefined || !ctx.wantsRow('caption')) return '';
        const cap = ctx.options().caption?.(row);
        if (!cap) return '';
        m.cls.push(cap.cls);
        for (const k of Object.keys(cap.style)) m.style[k] = cap.style[k];
        m.body = { feature: 'captions', data: null, slot: { kind: 'caption', params: { row, rowIndex: ri } } };
        return `cap|${cap.cls}`;
      },
    };
  },
});
