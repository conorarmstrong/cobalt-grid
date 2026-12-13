import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import { Dirty } from '../contracts/view.js';

// Cells that span columns or rows. The adapter resolves the spans (column rules, auto merge, sheet merges) and hands them over as
// `options.spans`. The row model reads them through the `span` hook, draws the cell at the width and height of its span, and leaves
// the cells it covers out. A span that starts before the drawn columns and reaches into them is drawn too.

export const spans: RenderFeature<never> = {
  id: 'spans',
  part: 'spans',
  cssParts: [],
  deps: Dirty.DATA | Dirty.ROWS | Dirty.COLUMNS | Dirty.OPTIONS,
  needed: (options) => options.spans !== undefined,
  install(ctx): FeatureHooks<never> {
    return {
      span: (ri, ci) => ctx.options().spans?.get(ri, ci),
      maxColSpan: () => ctx.options().spans?.maxColSpan ?? 1,
    };
  },
};
