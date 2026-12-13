/**
 * The public class names of the grid, as docs/THEMING.md lists them. They are stable hooks for CSS, so a
 * renderer writes them from here and never spells one out twice.
 */
export const CLASSES = {
  // Cells
  cell: 'cg-cell',
  cellRight: 'cg-cell-right',
  cellCenter: 'cg-cell-center',
  pinnedLeft: 'cg-pinned-left',
  pinnedRight: 'cg-pinned-right',
  cellSpanned: 'cg-cell-spanned',
  cellText: 'cg-cell-text',
  cellActive: 'cg-cell-active',
  cellInRange: 'cg-cell-in-range',
  cellEditing: 'cg-cell-editing',
  cellInvalid: 'cg-cell-invalid',
  cellWarning: 'cg-cell-warning',
  cellPending: 'cg-cell-pending',
  rowPending: 'cg-row-pending',
  cellRejected: 'cg-cell-rejected',
  rowRejected: 'cg-row-rejected',
  rejectMarker: 'cg-reject-marker',
  cellElsewhere: 'cg-cell-elsewhere',
  elsewhereMarker: 'cg-elsewhere-marker',
  cellEditor: 'cg-cell-editor',
  // Built-in renderers
  badge: 'cg-badge',
  progress: 'cg-progress',
  progressTrack: 'cg-progress-track',
  progressFill: 'cg-progress-fill',
  progressLabel: 'cg-progress-label',
  rating: 'cg-rating',
  ratingOn: 'cg-rating-on',
  ratingOff: 'cg-rating-off',
  checkbox: 'cg-checkbox',
  flash: 'cg-flash',
  flashUp: 'cg-flash-up',
  flashDown: 'cg-flash-down',
  skeleton: 'cg-skeleton',
  // Rows
  row: 'cg-row',
  rowOdd: 'cg-row-odd',
  rowEven: 'cg-row-even',
  rowSelected: 'cg-row-selected',
  rowGroup: 'cg-row-group',
  rowPinned: 'cg-row-pinned',
  rowDragOver: 'cg-row-drag-over',
  groupField: 'cg-group-field',
  groupValue: 'cg-group-value',
  groupCount: 'cg-group-count',
  treeCell: 'cg-tree-cell',
  expandBtn: 'cg-expand-btn',
  // Header and selection
  headerCell: 'cg-header-cell',
  headerSorted: 'cg-header-sorted',
  headerRight: 'cg-header-right',
  fillHandle: 'cg-fill-handle',
  // Remote cursors
  cellRemote: 'cg-cell-remote',
  remoteCursor: 'cg-remote-cursor',
  remoteCursorLabels: 'cg-remote-cursor-labels',
  remoteCursorLabel: 'cg-remote-cursor-label',
} as const;

export type ClassKey = keyof typeof CLASSES;
