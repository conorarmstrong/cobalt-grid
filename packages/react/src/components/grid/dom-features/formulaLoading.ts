import { Dirty, type FeatureHooks, type RenderFeature } from '@cobalt-grid/dom/internal';
import { FORMULA_LOADING } from '../../../hooks/useCobaltGrid.js';

// A cell whose formula has not been worked out because the formula engine is still loading. It shows a mark and is busy, whatever
// the app's renderer would draw, which is not asked for a value that is not there.

export const formulaLoading: RenderFeature<never> = {
  id: 'formulaLoading',
  part: 'formulaLoading',
  cssParts: [],
  deps: Dirty.DATA | Dirty.OPTIONS,
  needed: (options) => options.formulaLoading !== undefined,
  install(ctx): FeatureHooks<never> {
    return {
      cellModel(m, p, ri) {
        if (m.attrs['data-ci'] === undefined || !ctx.options().formulaLoading?.(ri, p.colIndex, p.value)) return '';
        m.content = { kind: 'text', text: FORMULA_LOADING };
        delete m.attrs['data-cg-slot'];
        m.attrs['aria-busy'] = 'true';
        return 'formulaLoading';
      },
    };
  },
};
