// The props that switch the lazy parts of the grid on, by part name. This file is in the first load, so it holds names and nothing else.
// A part is wanted while one of its props is set: a value that is not empty, and for a list not an empty one. A test fails when this and
// `partRegistry.ts` do not name the same parts, or a name is not a prop of `CobaltGrid`. How to add a part is at the top of the registry.

import type { CobaltGridProps } from './CobaltGrid.js';

export const PART_PROPS = {
  sheet: ['mergedCells', 'conditionalFormats', 'colourScales', 'overlays', 'enableCellNotes', 'enableMergeCells', 'enableConditionalFormatting'],
  columnEvents: ['onColumnsEdited', 'onColumnRenamed', 'onColumnMoved', 'onColumnResized', 'onColumnPinned', 'onColumnVisibilityChanged'],
  controlled: [
    'sortModel', 'onSortModelChange', 'filters', 'onFiltersChange', 'quickSearch', 'onQuickSearchChange', 'grouping', 'onGroupingChange', 'pivot', 'onPivotChange',
    'pagination', 'onPaginationChange', 'columnState', 'onColumnStateChange', 'selectedRowIds', 'onSelectedRowIdsChange', 'expandedGroups', 'onExpandedGroupsChange',
    'activeCell', 'onActiveCellChange', 'cellSelection', 'onCellSelectionChange',
  ],
  filterGroupEvents: ['onColumnFilterChanged', 'onGroupOpened', 'onGroupClosed'],
  // The flash is also asked for by `flashCells`: the grid requests the part itself for that
  rowExtras: ['detailGrid'],
} as const satisfies Record<string, readonly (keyof CobaltGridProps)[]>;
