import { rowFeatures as sharedFeatures } from '@cobalt-grid/dom/row-features';
import { ROW_FEATURES_CSS } from '@cobalt-grid/dom/feature-css';
import type { RenderFeature } from '@cobalt-grid/dom/internal';

// The row features of the shared view, for the grids that have group, totals, tree, detail or loading rows. A part, so a plain grid
// never downloads them.
export { ROW_FEATURES_CSS };

/**
 * Puts the class the rules of the tree guide lines hang off on the viewport, as the React grid puts it on its root. It follows
 * `treeData.guideLines`, so a tree can gain or lose its lines.
 */
function guideLines<T>(): RenderFeature<T> {
  return {
    id: 'treeGuides',
    part: 'rows',
    cssParts: [],
    deps: 0,
    needed: (_o, s) => s.treeData.enabled,
    install: (ctx) => ({
      afterPaint() {
        const host = ctx.view.dom.viewport;
        const on = ctx.engine.getState().treeData.guideLines === true;
        if (host.classList.contains('cg-tree-guided') !== on) host.classList.toggle('cg-tree-guided', on);
      },
    }),
  };
}

export const rowFeatures = <T>(): RenderFeature<T>[] => [...sharedFeatures<T>(), guideLines<T>()];
