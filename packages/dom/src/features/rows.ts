// The row features of the shared body. React hands the ones that are first-load in its own body over directly. The element loads them
// lazily by part.
import type { GridEngine } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { ViewOptions } from '../contracts/view.js';
import type { ColumnLayout } from '../layout.js';
import { captionFeature } from './caption.js';
import { detailFeature } from './detail.js';
import { fullWidthFeature } from './fullWidth.js';
import { groupFeature } from './group.js';
import { loadingFeature } from './loading.js';
import { treeFeature } from './tree.js';

export { expandMark } from './shared.js';
export { captionFeature, detailFeature, fullWidthFeature, groupFeature, loadingFeature, treeFeature };

/** The structural row features, in hook order */
export function rowFeatures<T>(): RenderFeature<T>[] {
  return [groupFeature<T>(), fullWidthFeature<T>(), treeFeature<T>(), detailFeature<T>(), loadingFeature<T>(), captionFeature<T>()];
}

/**
 * The hooks of the features a grid needs, with no view: for a static body, which a server render draws from the same models the view
 * draws. `wantsRow` says which whole-row content the framework draws.
 */
export function staticHooks<T>(engine: GridEngine<T>, options: ViewOptions<T>, layout: ColumnLayout<T>, wantsRow: (kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'expandIcon' | 'loadingCell') => boolean): FeatureHooks<T>[] {
  const state = engine.getState();
  return rowFeatures<T>()
    .filter((f) => f.needed(options, state))
    .map((f) =>
      f.install({
        engine,
        view: undefined as never,
        options: () => options,
        invalidate: () => undefined,
        anchor: { capture: () => ({ rowId: 0, offset: 0 }), restore: () => undefined },
        keepAlive: () => () => undefined,
        layout: () => layout,
        wantsRow,
        t: options.t,
      })
    );
}
