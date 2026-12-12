import {
  Teleport,
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowReactive,
  shallowRef,
  toRaw,
  watch,
  type PropType,
} from 'vue';
import type { CellAddress, CellRange, ColumnDef, ColumnFilter, GridRow, MasterDetailConfig, RowId, RowsChangedEvent, ServerDataSource, SortModelItem } from '@cobalt-grid/core';
import type { CobaltGridElement, ContextMenuParams, LocaleText, MenuEntry, PasteResult, WebComponentTheme } from '@cobalt-grid/web-components';

export type { ContextMenuParams, LocaleText, MenuEntry, PasteResult, WebComponentTheme };

type Data = Record<string, unknown>;

/** Detail of `cobalt-cell-edit`. */
export interface CellEditDetail {
  rowId: RowId;
  colKey: string;
  value: unknown;
}
/** Detail of `cobalt-sort-change`. */
export interface SortChangeDetail {
  sortModel: SortModelItem[];
}
/** Detail of `cobalt-row-click`. */
export interface RowClickDetail<T = Data> {
  rowId: RowId;
  row: T;
}
/** Detail of `cobalt-filter-change`. */
export interface FilterChangeDetail {
  quickSearch: string;
  filters: ColumnFilter[];
}
export interface ZoomChangeDetail {
  zoom: number;
}

/** Detail of `cobalt-cells-changed`. */
export interface CellsChangedDetail {
  changes: Array<{ rowId: RowId; colKey: string; before: unknown; after: unknown }>;
  source: 'edit' | 'paste' | 'clear' | 'fill' | 'undo' | 'redo';
}
/** Detail of `cobalt-row-selection-change`. */
export interface RowSelectionChangeDetail {
  selectedRowIds: RowId[];
}

/** Detail of `cobalt-export`. CSV and JSON carry `content`, the binary formats carry `byteLength`. */
export interface ExportDetail {
  format: 'csv' | 'json' | 'xlsx' | 'pdf';
  content?: string;
  byteLength?: number;
}

/** Detail of `cobalt-cell-click`. */
export interface CellClickDetail {
  rowId: RowId;
  rowIndex: number;
  colKey: string;
  colIndex: number;
  value: unknown;
}
/** Detail of `cobalt-row-dblclick`. */
export interface RowDblClickDetail<T = Data> {
  rowId: RowId;
  row: T;
  rowIndex: number;
}
/** Detail of `cobalt-selection-change`. */
export interface SelectionChangeDetail {
  activeCell: CellAddress | null;
  ranges: CellRange[];
}
/** Detail of `cobalt-page-change`. */
export interface PageChangeDetail {
  pageIndex: number;
  pageSize: number;
  pageCount: number;
}
/** Detail of `cobalt-column-change`. `colKey` is absent for a reorder. */
export interface ColumnChangeDetail {
  change: 'width' | 'pin' | 'visibility' | 'order';
  colKey?: string;
}
/** Detail of `cobalt-column-filter-change`. `filter` is null when the column's filter was removed. */
export interface ColumnFilterChangeDetail {
  colKey: string;
  filter: ColumnFilter | null;
}
/** Detail of `cobalt-group-open` and `cobalt-group-close`. */
export interface GroupToggleDetail {
  groupKey: string;
  level: number;
}
/** Detail of `cobalt-copy` and `cobalt-cut`. */
export interface ClipboardDetail {
  text: string;
  rows: number;
  columns: number;
}
/** Detail of `cobalt-scroll`. */
export interface ScrollDetail {
  scrollTop: number;
  scrollLeft: number;
}
/** Detail of `cobalt-load`. */
export interface LoadDetail {
  url: string;
  rowCount: number;
}
/** Detail of `cobalt-load-error`. */
export interface LoadErrorDetail {
  url: string | null;
  error: Error;
  message: string;
}
/** Detail of `cobalt-menu-open`. `cobalt-menu-close` carries an empty object. */
export interface MenuOpenDetail {
  menu: 'context' | 'export' | 'column' | 'columns';
  rowIndex?: number;
  colIndex?: number;
  colKey?: string;
}

/**
 * What a template ref to `<CobaltGrid>` gives you. `element` is the raw
 * `<cobalt-grid>` element, so any method the element gains later is reachable
 * through it without a wrapper release.
 */
export interface CobaltGridHandle<T extends Data = Data> {
  /** The underlying element, or null before the client has mounted it. */
  readonly element: CobaltGridElement<T> | null;
  /** Keys of the rows ticked in the checkbox column. Assign to tick rows from code. */
  selectedRowIds: Set<RowId>;
  setQuickSearch(query: string): void;
  exportCSV(): string;
  exportJSON(): string;
  exportXLSX(): Promise<Uint8Array>;
  exportPDF(): Promise<Uint8Array>;
  loadFromUrl(url: string): Promise<boolean>;
  hydrateFromHtmlTable(table: HTMLTableElement): void;
  undo(): void;
  redo(): void;
}

/** Custom events the wrapper re-emits with their `detail` as the payload. */
const EVENTS = {
  'cobalt-cell-edit': 'onCobaltCellEdit',
  'cobalt-sort-change': 'onCobaltSortChange',
  'cobalt-row-click': 'onCobaltRowClick',
  'cobalt-filter-change': 'onCobaltFilterChange',
  'cobalt-rows-changed': 'onCobaltRowsChanged',
  'cobalt-export': 'onCobaltExport',
  'cobalt-zoom-change': 'onCobaltZoomChange',
  'cobalt-paste': 'onCobaltPaste',
  'cobalt-cells-changed': 'onCobaltCellsChanged',
  'cobalt-row-selection-change': 'onCobaltRowSelectionChange',
  'cobalt-selection-change': 'onCobaltSelectionChange',
  'cobalt-page-change': 'onCobaltPageChange',
  'cobalt-column-change': 'onCobaltColumnChange',
  'cobalt-column-filter-change': 'onCobaltColumnFilterChange',
  'cobalt-group-open': 'onCobaltGroupOpen',
  'cobalt-group-close': 'onCobaltGroupClose',
  'cobalt-cell-click': 'onCobaltCellClick',
  'cobalt-row-dblclick': 'onCobaltRowDblclick',
  'cobalt-copy': 'onCobaltCopy',
  'cobalt-cut': 'onCobaltCut',
  'cobalt-scroll': 'onCobaltScroll',
  'cobalt-load': 'onCobaltLoad',
  'cobalt-load-error': 'onCobaltLoadError',
  'cobalt-menu-open': 'onCobaltMenuOpen',
  'cobalt-menu-close': 'onCobaltMenuClose',
} as const;

const TAG = 'cobalt-grid';

export const CobaltGrid = defineComponent({
  name: 'CobaltGrid',
  props: {
    /** Rows. Use `v-model:rows` to receive edits and row changes. */
    rows: { type: Array as PropType<Array<Data | GridRow<Data>>>, default: undefined },
    columns: { type: Array as PropType<ColumnDef<Data>[]>, default: undefined },
    theme: { type: String as PropType<WebComponentTheme>, default: undefined },
    /** A CSS length such as `420px`. */
    height: { type: String, default: undefined },
    quickSearch: { type: String, default: undefined },
    pagination: { type: Boolean, default: false },
    pageSize: { type: Number, default: undefined },
    editable: { type: Boolean, default: false },
    /** How large the sheet is drawn, from `0.5` to `2`. */
    zoom: { type: Number, default: undefined },
    /** Lets the user zoom, with Ctrl and the mouse wheel and a slider. */
    zoomControl: { type: Boolean, default: false },
    /** URL the element loads rows from. */
    src: { type: String, default: undefined },
    /** A checkbox column. The ticked rows come through `cobalt-row-selection-change`. */
    rowSelection: { type: Boolean, default: false },
    /** The cell context menu. */
    contextMenu: { type: Boolean, default: false },
    /** Replaces the context menu. It gets the cell and the default entries, and returns the whole list. */
    contextMenuItems: { type: Function as PropType<(params: ContextMenuParams, defaults: MenuEntry[]) => MenuEntry[]>, default: undefined },
    /** The formula bar. */
    formulaBar: { type: Boolean, default: false },
    /** One Export menu in place of the CSV, XLSX and PDF buttons. */
    exportMenu: { type: Boolean, default: false },
    /** Undo and Redo buttons in the toolbar. */
    undoButtons: { type: Boolean, default: false },
    /** Turns off the fill handle and Ctrl+D. */
    noFillHandle: { type: Boolean, default: false },
    /** Shows the strip where a header is dropped to group by it. */
    groupPanel: { type: Boolean, default: false },
    /** Columns, by key, whose equal neighbouring cells are merged. */
    autoMergeColumns: { type: Array as PropType<string[]>, default: undefined },
    /** Number format locale, such as `de-DE`. */
    locale: { type: String, default: undefined },
    /** ISO 4217 code used by currency columns, such as `EUR`. */
    currency: { type: String, default: undefined },
    /** Layout direction. `auto` follows the direction the element inherits. */
    dir: { type: String as PropType<'ltr' | 'rtl' | 'auto'>, default: undefined },
    /** A row of filter inputs under the header. */
    floatingFilters: { type: Boolean, default: false },
    /** Row height in pixels. The theme's height applies when it is left out. */
    rowHeight: { type: Number, default: undefined },
    /** Overrides for the grid's text. */
    localeText: { type: Object as PropType<Partial<LocaleText>>, default: undefined },
    /** A server-side data source. */
    serverSide: { type: Object as PropType<ServerDataSource<Data>>, default: undefined },
    /** Master-detail settings. The `detail` slot turns it on. */
    masterDetail: { type: Object as PropType<Partial<MasterDetailConfig<Data>>>, default: undefined },
  },
  emits: {
    'update:rows': (_rows: GridRow<Data>[]) => true,
    'cobalt-cell-edit': (_detail: CellEditDetail) => true,
    'cobalt-sort-change': (_detail: SortChangeDetail) => true,
    'cobalt-row-click': (_detail: RowClickDetail) => true,
    'cobalt-filter-change': (_detail: FilterChangeDetail) => true,
    'cobalt-rows-changed': (_detail: RowsChangedEvent<Data>) => true,
    'cobalt-export': (_detail: ExportDetail) => true,
    'cobalt-zoom-change': (_detail: ZoomChangeDetail) => true,
    'cobalt-paste': (_detail: PasteResult) => true,
    'cobalt-cells-changed': (_detail: CellsChangedDetail) => true,
    'cobalt-row-selection-change': (_detail: RowSelectionChangeDetail) => true,
    'cobalt-selection-change': (_detail: SelectionChangeDetail) => true,
    'cobalt-page-change': (_detail: PageChangeDetail) => true,
    'cobalt-column-change': (_detail: ColumnChangeDetail) => true,
    'cobalt-column-filter-change': (_detail: ColumnFilterChangeDetail) => true,
    'cobalt-group-open': (_detail: GroupToggleDetail) => true,
    'cobalt-group-close': (_detail: GroupToggleDetail) => true,
    'cobalt-cell-click': (_detail: CellClickDetail) => true,
    'cobalt-row-dblclick': (_detail: RowDblClickDetail) => true,
    'cobalt-copy': (_detail: ClipboardDetail) => true,
    'cobalt-cut': (_detail: ClipboardDetail) => true,
    'cobalt-scroll': (_detail: ScrollDetail) => true,
    'cobalt-load': (_detail: LoadDetail) => true,
    'cobalt-load-error': (_detail: LoadErrorDetail) => true,
    'cobalt-menu-open': (_detail: MenuOpenDetail) => true,
    'cobalt-menu-close': (_detail: Record<string, never>) => true,
  },
  setup(props, { emit, expose, slots }) {
    const el = shallowRef<CobaltGridElement<Data> | null>(null);
    // True once the element module has loaded and the tag is upgraded. Properties
    // set before that would shadow the element's accessors, so we wait.
    const ready = ref(false);
    let lastEmitted: unknown = null;
    let disposed = false;

    onMounted(async () => {
      // The element module extends HTMLElement at load, so it can only run in a browser.
      await import('@cobalt-grid/web-components');
      if (disposed) return;
      await customElements.whenDefined(TAG);
      if (!disposed) ready.value = true;
    });
    onBeforeUnmount(() => {
      disposed = true;
    });

    // The `cell-<key>` and `detail` slots are drawn into the cells the element hands over, through Teleport
    const hosts = shallowReactive(new Map<HTMLElement, { id: number; slot: string; arg: unknown }>());
    let hostId = 0;
    const own = (slot: string) => (host: HTMLElement, arg: unknown) => {
      const had = hosts.get(host);
      // The same slot in the same cell keeps its key, so the component inside is updated and not made again
      hosts.set(host, { id: had?.slot === slot ? had.id : hostId++, slot, arg });
    };
    const columnsWithSlots = () =>
      props.columns?.map((c) =>
        slots[`cell-${c.key}`]
          ? { ...c, mountCell: own(`cell-${c.key}`), unmountCell: (host: HTMLElement) => void hosts.delete(host) }
          : c,
      );
    watch(
      [ready, () => props.columns],
      () => {
        if (ready.value && el.value && props.columns) el.value.columns = columnsWithSlots() as ColumnDef<Data>[];
      },
      { flush: 'post' },
    );
    let set: { merge?: unknown; server?: unknown; detail?: unknown } = {};
    watch(
      [ready, () => props.autoMergeColumns, () => props.serverSide, () => props.masterDetail],
      () => {
        const grid = el.value;
        if (!ready.value || !grid) return;
        // Only what differs is set: a source set again loads again, and a prop taken away is undone
        if (props.autoMergeColumns !== set.merge) grid.autoMergeColumns = props.autoMergeColumns ?? [];
        if (props.serverSide !== set.server) grid.serverSide = props.serverSide ?? null;
        if (props.masterDetail !== set.detail) grid.masterDetail = props.masterDetail;
        set = { merge: props.autoMergeColumns, server: props.serverSide, detail: props.masterDetail };
        if (slots.detail) {
          grid.renderDetailRow = (row, host) => {
            own('detail')(host, { row });
            return () => void hosts.delete(host);
          };
        }
      },
      { flush: 'post' },
    );
    watch(
      [ready, () => props.rows],
      () => {
        if (!ready.value || !el.value || !props.rows) return;
        // Skip the array we just emitted through v-model. It is already in the grid.
        // `v-model` may hand the array back as a reactive proxy, so compare the raw array
        if (toRaw(props.rows) === lastEmitted) return;
        el.value.rows = props.rows;
      },
      { flush: 'post' },
    );

    watch(
      [ready, () => props.contextMenuItems],
      () => {
        if (ready.value && el.value) el.value.contextMenuItems = props.contextMenuItems as never;
      },
      { flush: 'post' },
    );

    watch(
      [ready, () => props.localeText],
      () => {
        if (ready.value && el.value) el.value.localeText = props.localeText;
      },
      { flush: 'post' },
    );

    const publishRows = () => {
      if (!el.value) return;
      const next = el.value.rows;
      lastEmitted = next;
      emit('update:rows', next);
    };

    const need = (): CobaltGridElement<Data> => {
      if (!el.value) throw new Error('<CobaltGrid> is not mounted in a browser yet.');
      return el.value;
    };
    expose({
      get element() {
        return el.value;
      },
      get selectedRowIds() {
        return need().selectedRowIds;
      },
      set selectedRowIds(ids: Set<RowId>) {
        need().selectedRowIds = ids;
      },
      setQuickSearch: (q: string) => need().setQuickSearch(q),
      exportCSV: () => need().exportCSV(),
      exportJSON: () => need().exportJSON(),
      exportXLSX: () => need().exportXLSX(),
      exportPDF: () => need().exportPDF(),
      loadFromUrl: (url: string) => need().loadFromUrl(url),
      hydrateFromHtmlTable: (t: HTMLTableElement) => need().hydrateFromHtmlTable(t),
      undo: () => need().undo(),
      redo: () => need().redo(),
    } satisfies CobaltGridHandle);

    return () => {
      const attrs: Record<string, unknown> = { ref: el };
      if (props.theme !== undefined) attrs.theme = props.theme;
      if (props.height !== undefined) attrs.height = props.height;
      if (props.quickSearch !== undefined) attrs['quick-search'] = props.quickSearch;
      if (props.pageSize !== undefined) attrs['page-size'] = props.pageSize;
      if (props.src !== undefined) attrs.src = props.src;
      if (props.pagination) attrs.pagination = '';
      if (props.editable) attrs.editable = '';
      // `^` keeps it an attribute: Vue would set the property, which the element's attribute then overrules
      if (props.zoom !== undefined) attrs['^zoom'] = props.zoom;
      if (props.zoomControl) attrs['zoom-control'] = '';
      if (props.rowSelection) attrs['row-selection'] = '';
      if (props.contextMenu) attrs['context-menu'] = '';
      if (props.formulaBar) attrs['formula-bar'] = '';
      if (props.exportMenu) attrs['export-menu'] = '';
      if (props.undoButtons) attrs['undo-buttons'] = '';
      if (props.noFillHandle) attrs['no-fill-handle'] = '';
      if (props.groupPanel) attrs['group-panel'] = '';
      if (props.floatingFilters) attrs['floating-filters'] = '';
      if (props.locale !== undefined) attrs.locale = props.locale;
      if (props.currency !== undefined) attrs.currency = props.currency;
      if (props.dir !== undefined) attrs.dir = props.dir;
      if (props.rowHeight !== undefined) attrs['row-height'] = props.rowHeight;
      for (const [name, handler] of Object.entries(EVENTS)) {
        attrs[handler] = (event: Event) => {
          (emit as (name: string, detail: unknown) => void)(name, (event as CustomEvent).detail);
          if (name === 'cobalt-cell-edit' || name === 'cobalt-rows-changed' || name === 'cobalt-cells-changed') publishRows();
        };
      }
      // Undeclared props, attributes and listeners fall through to the element.
      const slotted = [...hosts].map(([host, { id, slot, arg }]) => h(Teleport as never, { to: host, key: id }, slots[slot]?.(arg)));
      return h(TAG, attrs, slotted);
    };
  },
});

export default CobaltGrid;
