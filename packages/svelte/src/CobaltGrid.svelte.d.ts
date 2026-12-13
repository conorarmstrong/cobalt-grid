import type { Component } from 'svelte';
import type { RowId } from '@cobalt-grid/core';
import type { CobaltGridElement, CobaltGridHandle, Data } from './events.js';
import type { CobaltGridProps } from './props.js';

/** The methods a `bind:this` reference to `<CobaltGrid>` gives you. They throw before the client has mounted the grid. */
export interface CobaltGridMethods extends Omit<CobaltGridHandle, 'element' | 'selectedRowIds'> {
  /** The raw `<cobalt-grid>` element, or null before the client has mounted it. */
  getElement(): CobaltGridElement<Data> | null;
  getSelectedRowIds(): Set<RowId>;
  setSelectedRowIds(ids: Set<RowId>): void;
}

declare const CobaltGrid: Component<CobaltGridProps, CobaltGridMethods, 'rows'>;
type CobaltGrid = ReturnType<typeof CobaltGrid>;
export default CobaltGrid;
