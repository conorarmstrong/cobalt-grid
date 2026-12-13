// The row features of the shared body. React hands the ones that are first-load in its own body over directly. The element loads them
// lazily by part.
import type { RenderFeature } from '../contracts/feature.js';
import { captionFeature } from './caption.js';
import { detailFeature } from './detail.js';
import { fullWidthFeature } from './fullWidth.js';
import { groupFeature } from './group.js';
import { loadingFeature } from './loading.js';
import { treeFeature } from './tree.js';

export { captionFeature, detailFeature, fullWidthFeature, groupFeature, loadingFeature, treeFeature };

/** The structural row features, in hook order */
export function rowFeatures<T>(): RenderFeature<T>[] {
  return [groupFeature<T>(), fullWidthFeature<T>(), treeFeature<T>(), detailFeature<T>(), loadingFeature<T>(), captionFeature<T>()];
}
