import { preload } from '@cobalt-grid/web-components';
import { cellFeaturesPart, editingPart, editorHostPart, extrasPart, gesturesPart, headerPart, inPlacePart, menuPart, pagerPart, rowFeaturesPart, selectionPart, toolsPart } from '../../web-components/src/parts';

/** Loads the lazy parts of the element, so a synchronous test finds them in. */
export async function preloadElementParts(): Promise<void> {
  await Promise.all([preload(), editingPart.load(), editorHostPart.load(), gesturesPart.load(), inPlacePart.load(), extrasPart.load(), headerPart.load(), menuPart.load(), pagerPart.load(), rowFeaturesPart.load(), cellFeaturesPart.load(), selectionPart.load(), toolsPart.load()]);
}
