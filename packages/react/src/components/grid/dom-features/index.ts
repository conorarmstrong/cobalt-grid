import type { GridEngine } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature, ViewOptions } from '@cobalt-grid/dom/internal';
import { cellButtons, cellDecor, richContent, rowSpacing, rowStyling, spans, wrapText } from '@cobalt-grid/dom/body-models';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
import { formulaLoading } from './formulaLoading.js';

// The feature modules the static body (a server render and the first client render) draws with. They change what the first markup
// holds, so they are in the first load. The ones that only add to it once a grid is running (flashes, find marks and the cursors of
// other users) are in `./late.ts`, with the live view. Each module installs when a grid needs it, so a plain grid
// keeps the view's quick path.

export const staticFeatures: ReadonlyArray<RenderFeature<never>> = [richContent, cellButtons, spans, cellDecor, wrapText, rowStyling, rowSpacing, formulaLoading as RenderFeature<never>];

/**
 * The hooks of the features a grid needs, for the static body, which has no view. A feature that installs here must not read the
 * view in `install`.
 */
export function staticHooks<T>(engine: GridEngine<T>, options: ViewOptions<T>, layout: ColumnLayout<T>): FeatureHooks<T>[] {
  const state = engine.getState();
  const out: FeatureHooks<T>[] = [];
  for (const f of staticFeatures as unknown as ReadonlyArray<RenderFeature<T>>) {
    if (!f.needed(options, state)) continue;
    out.push(
      f.install({
        engine,
        view: undefined as never,
        options: () => options,
        invalidate: () => undefined,
        anchor: { capture: () => ({ rowId: 0, offset: 0 }), restore: () => undefined },
        keepAlive: () => () => undefined,
        layout: () => layout,
        wantsRow: () => false,
        t: options.t,
      })
    );
  }
  return out;
}

/** The data types of cells whose content runs code in the cell, so the framework draws them from the same code the React body has */
const FRAMEWORK_TYPES: ReadonlySet<string> = new Set(['markdown', 'link', 'button', 'actions', 'sparkline']);

/** Whether a column's cells are rating or progress cells that edit in place, which the framework draws */
export const isInPlaceColumn = (col: { dataType?: string; editInPlace?: boolean }): boolean => col.editInPlace === true && (col.dataType === 'rating' || col.dataType === 'progress');

/** Whether the framework draws the built-in content of this column: link, button, actions, sparkline and markdown cells, and cells that edit in place */
export const frameworkContent = (col: { dataType?: string; editInPlace?: boolean }): boolean => (col.dataType !== undefined && FRAMEWORK_TYPES.has(col.dataType)) || isInPlaceColumn(col);
