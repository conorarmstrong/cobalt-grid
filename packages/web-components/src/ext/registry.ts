import type { ElementPart } from './host.js';

// The lazy parts of the element. To add a feature, write a part file in this folder that default-exports an `ElementPart`, and add one line
// here. Then run the test in `__tests__/part-host.test.ts`: it prints the names to paste into `triggers.ts`, which the first load holds.

export interface PartDef {
  /** Properties of the element that switch the part on while they are truthy. The part reads them with `cx.prop`. */
  props?: string[];
  /** Attributes that switch it on while they are present */
  attrs?: string[];
  /** Methods the element gets, which load the part and call `handle.methods[name]`. They return a promise. */
  methods?: string[];
  /** Set the part on and call its `update('columns')` when columns with the settings it works are set. Not an attribute or property of the element. */
  columns?: boolean;
  /** The events the part raises, with the `cobalt-` prefix. `cx.emit` refuses any other. */
  events?: string[];
  load: () => Promise<{ default: ElementPart }>;
}

export const PARTS: Record<string, PartDef> = {
  fileImport: { props: ['fileImport'], load: () => import('./file-import.js') },
  sheet: {
    props: ['conditionalFormats', 'colourScales', 'cellNotes', 'cellMerges'],
    attrs: ['enable-cell-notes', 'enable-merge-cells'],
    events: ['cobalt-cell-notes-change', 'cobalt-merge-change'],
    load: () => import('./sheet.js'),
  },
  formatBar: { attrs: ['enable-cell-formatting'], load: () => import('./format-bar.js') },
  shell: {
    props: ['titleBar', 'popups', 'emptyAreaMenu'],
    methods: ['showPopup', 'hidePopup'],
    load: () => import('./shell.js'),
  },
  sort: { props: ['sortTypes', 'postSort', 'sortWorker'], load: () => import('./sort.js') },
  voiceAsk: {
    props: ['naturalLanguageFilter', 'aiSampleRows', 'aiTimeoutMs', 'enableVoiceInput'],
    attrs: ['enable-voice-input'],
    load: () => import('./voice-ask.js'),
  },
  display: {
    props: ['renderFocusOutline'],
    attrs: ['always-show-scrollbars', 'scroll-axis-lock', 'hide-focus-outline', 'state-marks', 'tab-behavior'],
    load: () => import('./display.js'),
  },
  chart: {
    props: ['chartModels'],
    attrs: ['enable-charts'],
    methods: ['createChart', 'updateChart', 'removeChart', 'openChartBuilder'],
    events: ['cobalt-chart-change'],
    load: () => import('./chart.js'),
  },
  pivot: {
    attrs: ['enable-pivot-switch', 'pivot-panel', 'pivot-tree-map', 'pivot-drill-down'],
    methods: ['showPivotRecords'],
    events: ['cobalt-pivot-drill-down', 'cobalt-pivot-tree-map-click'],
    load: () => import('./pivot.js'),
  },
  liveUpdates: { attrs: ['live-updates-control'], load: () => import('./live-updates.js') },
  headerSlots: {
    props: ['renderFloatingFilter'],
    load: () => import('./header-slots.js'),
  },
  pinned: {
    props: ['pinnedMaxWidth'],
    attrs: ['resizable-pinned-areas'],
    methods: ['setPinnedArea'],
    events: ['cobalt-pinned-area-change'],
    load: () => import('./pinned.js'),
  },
  find: {
    props: ['renderFindBar'],
    attrs: ['enable-find'],
    methods: ['find', 'findNext', 'findPrevious', 'closeFind'],
    load: () => import('./find.js'),
  },
  search: { props: ['searchOptions'], load: () => import('./search.js') },
  tooltips: { props: ['tooltips'], attrs: ['enable-tooltips'], load: () => import('./tooltips.js') },
  viewModes: {
    props: ['cardView', 'alignedGrids'],
    attrs: ['page-scroll', 'card-view'],
    load: () => import('./view-modes.js'),
  },
  chat: { props: ['chat'], methods: ['openChat', 'closeChat'], load: () => import('./chat.js') },
  propertyGrid: { props: ['propertyGrid'], events: ['cobalt-property-change'], load: () => import('./property-grid.js') },
  selection: {
    props: ['rangeHighlights', 'rangeHandle', 'copyOutline', 'pasteMode', 'bulkActions', 'previewChanges', 'clipboardJson'],
        methods: ['addRangeHighlight', 'removeRangeHighlight', 'clearRangeHighlights'],
    load: () => import('./selection.js'),
  },
  columnRules: { columns: true, load: () => import('./column-rules.js') },
  formulas: {
    props: ['namedRanges', 'validateFormula', 'formulaHelp'],
    load: () => import('./formulas.js'),
  },
  overlays: { props: ['overlays'], load: () => import('./overlays.js') },
  groupMenu: { props: ['groupHeaders'], load: () => import('./group-menu.js') },
  devtools: { props: ['devtools'], methods: ['openDevtools', 'closeDevtools'], load: () => import('./devtools.js') },
  sidebar: {
    props: ['sideBar'],
    attrs: ['side-bar'],
    methods: ['openSideBar', 'closeSideBar', 'getSideBarPanel'],
    events: ['cobalt-side-bar-change', 'cobalt-filter-opened', 'cobalt-filter-closed'],
    load: () => import('./sidebar.js'),
  },
  gantt: {
    props: ['ganttView'],
    events: ['cobalt-gantt-shift', 'cobalt-gantt-schedule', 'cobalt-gantt-resize', 'cobalt-gantt-link', 'cobalt-gantt-progress', 'cobalt-item-edit', 'cobalt-item-create', 'cobalt-item-delete'],
    load: () => import('./gantt.js'),
  },
  boards: {
    props: ['kanbanView', 'calendarView'],
    events: ['cobalt-card-move', 'cobalt-item-edit', 'cobalt-item-create', 'cobalt-item-delete'],
    load: () => import('./boards.js'),
  },
};
