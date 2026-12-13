import type { RenderFeature } from '@cobalt-grid/dom/internal';
import { cellButtons, cellDecor, findHighlight, flash, remoteCursors, richContent, rowSpacing, rowStyling, spans, wrapText } from '@cobalt-grid/dom/models';
import { formulaLoading } from './formulaLoading.js';

// Every feature the live body draws with: the ones of the static body, and the ones that only add to the markup once a grid is running.
// The static body leaves out flashes, find marks and the cursors of other users. A first render has none of them, and the 1.7.0 body
// drew the cursors from a lazy part.

export const bodyFeatures: ReadonlyArray<RenderFeature<never>> = [richContent, cellButtons, spans, cellDecor, wrapText, rowStyling, rowSpacing, flash, findHighlight, remoteCursors, formulaLoading as RenderFeature<never>];
