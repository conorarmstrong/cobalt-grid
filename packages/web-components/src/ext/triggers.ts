// The names that switch the lazy parts of the element on. This file is in the first load, so it holds names and nothing else. Each list is the
// union of the same list over the parts in registry.ts, in that order, and a test fails with the text to paste when they differ.

/** Properties that switch a part on. They are accessors that keep the value for the part to read. */
export const PART_PROPS: string[] = ['fileImport', 'conditionalFormats', 'colourScales', 'cellNotes', 'cellMerges', 'titleBar', 'popups', 'emptyAreaMenu', 'sortTypes', 'postSort', 'sortWorker', 'naturalLanguageFilter', 'aiSampleRows', 'aiTimeoutMs', 'enableVoiceInput', 'renderFocusOutline', 'chartModels', 'renderFloatingFilter', 'pinnedMaxWidth', 'renderFindBar', 'searchOptions', 'tooltips', 'cardView', 'alignedGrids', 'chat', 'propertyGrid', 'rangeHighlights', 'rangeHandle', 'copyOutline', 'pasteMode', 'bulkActions', 'previewChanges', 'clipboardJson', 'namedRanges', 'validateFormula', 'formulaHelp', 'overlays', 'groupHeaders', 'devtools', 'sideBar', 'ganttView', 'kanbanView', 'calendarView'];

/** Attributes that switch a part on. They are observed attributes of the element. */
export const PART_ATTRS: string[] = ['enable-cell-notes', 'enable-merge-cells', 'enable-cell-formatting', 'enable-voice-input', 'always-show-scrollbars', 'scroll-axis-lock', 'hide-focus-outline', 'state-marks', 'tab-behavior', 'enable-charts', 'enable-pivot-switch', 'pivot-panel', 'pivot-tree-map', 'pivot-drill-down', 'live-updates-control', 'resizable-pinned-areas', 'enable-find', 'enable-tooltips', 'page-scroll', 'card-view', 'side-bar'];

/** Methods a part provides. Each returns a promise, because the part may have to load. */
export const PART_METHODS: string[] = ['showPopup', 'hidePopup', 'createChart', 'updateChart', 'removeChart', 'openChartBuilder', 'showPivotRecords', 'setPinnedArea', 'find', 'findNext', 'findPrevious', 'closeFind', 'openChat', 'closeChat', 'addRangeHighlight', 'removeRangeHighlight', 'clearRangeHighlights', 'openDevtools', 'closeDevtools', 'openSideBar', 'closeSideBar', 'getSideBarPanel'];
