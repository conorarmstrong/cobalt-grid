// The row features of the shared body. React hands the ones that are first-load in its own body over directly. The element loads them
// lazily by part.
import type { RenderFeature } from '../contracts/feature.js';
import { groupFeature } from './group.js';

export { groupFeature };

/** The structural row features, in hook order */
export function rowFeatures<T>(): RenderFeature<T>[] {
  return [groupFeature<T>()];
}
