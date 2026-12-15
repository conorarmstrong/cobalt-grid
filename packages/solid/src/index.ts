import { createEffect, createSignal, on, onCleanup, onMount, untrack, type JSX } from 'solid-js';
import { isServer, render } from 'solid-js/web';
import type { ColumnDef, GridEngine, GridRow, MasterDetailConfig, RowId, ServerDataSource } from '@cobalt-grid/core';
import { warnOnce } from '@cobalt-grid/core/internal';
import { CONTROLLED, ELEMENT_METHODS, EVENTS, FLAG_ATTRS, PART_PROPS, TAG, VALUE_ATTRS, handlerName, kebab } from './events.js';
import type { CellRendererParams, CobaltGridElement, CobaltGridHandle, ContextMenuParams, ControlProps, Data, EventDetails, GridImportOptions, LocaleText, MenuEntry, PartAttrs, PartProps, WebComponentTheme, SwipeActions, RowOptions } from './events.js';

export type { CellRendererParams, ContextMenuParams, GridImportOptions, LocaleText, MenuEntry, PasteResult, WebComponentTheme, CellEditDetail, SortChangeDetail, RowClickDetail, FilterChangeDetail, ZoomChangeDetail, CellsChangedDetail, RowSelectionChangeDetail, ExportDetail, ImportDetail, CellClickDetail, RowDblClickDetail, SelectionChangeDetail, PageChangeDetail, ColumnChangeDetail, ColumnFilterChangeDetail, GroupToggleDetail, ClipboardDetail, ScrollDetail, LoadDetail, LoadErrorDetail, MenuOpenDetail, CobaltGridHandle, SwipeActions, RefreshDetail, SwipeActionDetail, CellNotesChangeDetail, ChartChangeDetail, MergeChangeDetail, PivotDrillDownDetail, PivotTreeMapClickDetail, RowOptions, RowResizedDetail, FilterBoxDetail, RowsMovedDetail, RowsDragEndDetail, SavedFiltersChangeDetail, PropertyChangeDetail, SideBarChangeDetail, GanttShiftDetail, GanttScheduleDetail, GanttProgressDetail, ElementGanttAllow, PinnedAreaChangeDetail, CardMoveDetail, ItemEditDetail, ItemCreateDetail, ItemDeleteDetail } from './events.js';


type Camel<S extends string> = S extends `${infer A}-${infer B}` ? `${A}${Camel<Capitalize<B>>}` : S;
/** `cobalt-cell-edit` becomes the callback prop `onCobaltCellEdit`. */
type Handlers = { [K in keyof EventDetails as `on${Capitalize<Camel<K & string>>}`]?: (detail: EventDetails[K]) => void };

/** Draws the cells of one column. It runs inside its own Solid root, and `params` is reactive. */
export type CellComponent = (params: () => CellRendererParams) => JSX.Element;
/** Draws the panel of an expanded master-detail row. */
export type DetailComponent = (row: () => GridRow<Data>) => JSX.Element;

export interface CobaltGridProps extends Handlers, ControlProps, PartAttrs, Partial<Omit<PartProps<Data>, 'fileImport'>> {
  /** Rows. Keep them in a signal and set it from `onRowsChange` to receive edits and row changes. */
  rows?: Array<Data | GridRow<Data>>;
  /** Called with the grid's rows after a cell edit, a paste, a clear, a fill, an undo or a row change. */
  onRowsChange?: (rows: GridRow<Data>[]) => void;
  columns?: ColumnDef<Data>[];
  theme?: WebComponentTheme;
  /** A CSS length such as `420px`. */
  height?: string;
  quickSearch?: string;
  pagination?: boolean;
  pageSize?: number;
  editable?: boolean;
  /** How large the sheet is drawn, from `0.5` to `2`. */
  zoom?: number;
  zoomControl?: boolean;
  /** URL the element loads rows from. */
  src?: string;
  rowSelection?: boolean;
  contextMenu?: boolean;
  contextMenuItems?: (params: ContextMenuParams, defaults: MenuEntry[]) => MenuEntry[];
  /** Imports a file dropped on the grid. `true`, or the options of `importFile`. */
  fileImport?: boolean | GridImportOptions<Data>;
  /** Called before an export from a button, `exportAs` or `print`. Return `false` to stop it. */
  onBeforeExport?: CobaltGridElement<Data>['onBeforeExport'];
  /** Called after such an export is written. */
  onAfterExport?: CobaltGridElement<Data>['onAfterExport'];
  /** Buttons a row shows when a finger or pen swipes it sideways. `left` shows after a swipe to the left, `right` after a swipe to the right. */
  swipeActions?: SwipeActions<Data>;
  /** Called when a finger pulls the grid down at the top and lets go. The busy mark stays until the returned promise settles. */
  onRefresh?: () => void | Promise<unknown>;
  /** Turns on pull to refresh with no function: `cobalt-refresh` fires. */
  pullToRefresh?: boolean;
  formulaBar?: boolean;
  exportMenu?: boolean;
  undoButtons?: boolean;
  noFillHandle?: boolean;
  groupPanel?: boolean;
  autoMergeColumns?: string[];
  locale?: string;
  currency?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  floatingFilters?: boolean;
  /** Records resizing, moving, pinning and hiding columns as undo steps. */
  undoColumnChanges?: boolean;
  /** Tints the header and cells of the column under the pointer. */
  highlightHoveredColumn?: boolean;
  /** Sizes rows to fit wrapped columns. */
  autoHeight?: boolean;
  /** Adds Add, Duplicate and Remove column to the column menu. */
  userColumns?: boolean;
  /** Sends `cobalt-column-renamed`, `cobalt-columns-edited` and `cobalt-column-drag-outside` for changes made from code too. */
  columnEvents?: boolean;
  /** `'onRelease'` draws a guide line while a column is resized and sets the width on release. */
  columnResizeMode?: 'live' | 'onRelease';
  /** The accessible name of the grid. */
  ariaLabel?: string;
  /** The id of an element in the page whose text names the grid. */
  ariaLabelledby?: string;
  /** A picture to show under the pointer while a header is dragged. Text, an element, or null for the browser's. */
  columnDragImage?: (params: { column: ColumnDef<Data> }) => HTMLElement | string | null | undefined;
  /** Hides the header row. */
  hideHeader?: boolean;
  /** No cell can be changed. */
  readOnly?: boolean;
  /** Lets users drag the bottom edge of a row to set its height. */
  rowResize?: boolean;
  /** A CSP nonce for the element's styles. */
  nonce?: string;
  rowHeight?: number;
  localeText?: Partial<LocaleText>;
  serverSide?: ServerDataSource<Data>;
  masterDetail?: Partial<MasterDetailConfig<Data>>;
  /** Row, group and filter options: frozen and sticky rows, captions, row drag, load more, the draft row, filter pills and more. */
  rowOptions?: RowOptions<Data>;
  /** An engine you made, such as a view from `createTransposedView`. The grid shows it, and never destroys it. Without one the grid makes its own. `rows` and `columns` are ignored while it is given. */
  engine?: GridEngine<Data>;
  /** A component per column key. It draws that column's cells. */
  cells?: Record<string, CellComponent>;
  /** Draws the panel of an expanded master-detail row. It turns master-detail on. */
  detail?: DetailComponent;
  /** Gets the handle once the element exists. */
  ref?: (handle: CobaltGridHandle) => void;
  /** Class of the element. */
  class?: string;
  /** Style of the element. */
  style?: string;
}

/**
 * Draws `<cobalt-grid>` in the browser. On the server it draws nothing, because the element needs a DOM: render it
 * on the client, or behind `clientOnly` in SolidStart.
 */
export function CobaltGrid(props: CobaltGridProps): JSX.Element {
  if (isServer) return undefined;
  const grid = document.createElement(TAG) as CobaltGridElement<Data>;
  // True once the element module has loaded and the tag is upgraded. Properties
  // set before that would shadow the element's accessors, so we wait.
  const [ready, setReady] = createSignal(false);
  let lastPublished: unknown = null;
  let detailSet = false;
  let setSources: { merge?: unknown; server?: unknown; detail?: unknown } = {};

  onMount(() => {
    let disposed = false;
    // The element module extends HTMLElement at load, so it can only run in a browser.
    void import('@cobalt-grid/web-components')
      .then(() => customElements.whenDefined(TAG))
      .then(() => {
        if (!disposed) setReady(true);
      });
    onCleanup(() => {
      disposed = true;
    });
  });

  // Attributes
  createEffect(() => {
    for (const name of VALUE_ATTRS) {
      const value = props[name];
      if (value === undefined) grid.removeAttribute(kebab(name));
      else grid.setAttribute(kebab(name), String(value));
    }
    for (const name of FLAG_ATTRS) {
      if (props[name]) grid.setAttribute(kebab(name), '');
      else grid.removeAttribute(kebab(name));
    }
    // A value with its event prop is controlled: the element proposes a change and the app applies it by passing the new value
    for (const [name, handler, attr] of CONTROLLED) {
      if (props[name] !== undefined && typeof (props as Record<string, unknown>)[handler] === 'function') grid.setAttribute(attr, '');
      else grid.removeAttribute(attr);
    }
    if (props.class !== undefined) grid.className = props.class;
    if (props.style !== undefined) grid.setAttribute('style', props.style);
  });

  // The `cells` and `detail` components are drawn into the cells the element hands over, with Solid's render
  const hosts = new Map<HTMLElement, { slot: string; set: (arg: never) => void; dispose: () => void }>();
  const disown = (host: HTMLElement) => {
    hosts.get(host)?.dispose();
    hosts.delete(host);
  };
  const own = (slot: string, draw: (arg: () => never) => JSX.Element) => (host: HTMLElement, arg: unknown) => {
    const had = hosts.get(host);
    if (had && had.slot === slot) {
      had.set(arg as never);
      return;
    }
    if (had) disown(host);
    const [value, set] = createSignal(arg as never);
    hosts.set(host, { slot, set: (a) => set(() => a), dispose: render(() => draw(value), host) });
  };
  onCleanup(() => [...hosts.keys()].forEach(disown));

  // The engine goes in before the rows and columns, which would otherwise land in the element's own engine
  // With an engine the grid shows its data, so `rows` and `columns` are not applied.
  const engineOwnsData = () => {
    if (props.engine && (props.rows || props.columns)) warnOnce('engine-data', 'The `rows` and `columns` props are ignored when `engine` is given. The engine holds the data: set it on the engine.');
    return Boolean(props.engine);
  };
  let engineSet: GridEngine<Data> | undefined;
  createEffect(() => {
    const engine = props.engine;
    if (!ready() || (!engine && !engineSet)) return;
    grid.engine = engineSet = engine;
  });

  createEffect(() => {
    if (!ready() || !props.columns || engineOwnsData()) return;
    const cells = props.cells;
    // The component is read when it draws, so a changed `cells` reaches cells that are already mounted
    grid.columns = props.columns.map((c) =>
      cells?.[c.key]
        ? { ...c, mountCell: own('cell-' + c.key, ((arg: () => never) => props.cells?.[c.key]?.(arg)) as never), unmountCell: disown }
        : c,
    ) as ColumnDef<Data>[];
  });

  createEffect(() => {
    const options = props.rowOptions;
    if (ready() && (options || grid.rowOptions)) grid.rowOptions = options;
  });

  createEffect(() => {
    if (!ready()) return;
    const merge = props.autoMergeColumns;
    const server = props.serverSide;
    const detail = props.masterDetail;
    // Only what differs is set: a source set again loads again, and a prop taken away is undone
    if (merge !== setSources.merge) grid.autoMergeColumns = merge ?? [];
    if (server !== setSources.server) grid.serverSide = server ?? null;
    if (detail !== setSources.detail) grid.masterDetail = detail;
    setSources = { merge, server, detail };
    if (props.detail) {
      grid.renderDetailRow = (row, host) => {
        own('detail', ((arg: () => never) => props.detail?.(arg)) as never)(host, row);
        return () => disown(host);
      };
      detailSet = true;
    } else if (detailSet) {
      grid.renderDetailRow = null;
      detailSet = false;
    }
  });

  createEffect(() => {
    if (!ready()) return;
    grid.contextMenuItems = props.contextMenuItems as never;
    grid.columnDragImage = props.columnDragImage as never;
    grid.swipeActions = props.swipeActions;
    grid.onRefresh = props.onRefresh;
    grid.localeText = props.localeText;
  });

  const partSet: Record<string, unknown> = {};
  createEffect(() => {
    if (!ready()) return;
    grid.fileImport = props.fileImport ?? false;
    // Parts write some of these back, so only the ones that changed are set
    for (const name of PART_PROPS) {
      if (props[name] === partSet[name]) continue;
      partSet[name] = props[name];
      (grid as unknown as Record<string, unknown>)[name] = props[name];
    }
    grid.onBeforeExport = props.onBeforeExport;
    grid.onAfterExport = props.onAfterExport;
  });

  createEffect(
    on(
      () => [ready(), props.rows, props.engine] as const,
      ([isReady, rows]) => {
        if (!isReady || !rows || engineOwnsData()) return;
        // Skip the array we just published through onRowsChange. It is already in the grid.
        if (rows === lastPublished) return;
        grid.rows = rows;
      },
    ),
  );

  // Events: each `cobalt-*` event calls its `onCobalt*` prop with the event detail
  for (const name of EVENTS) {
    const listener = (event: Event) => {
      const handler = (props as Record<string, unknown>)[handlerName(name)];
      if (typeof handler === 'function') handler((event as CustomEvent).detail);
      // The prop that controls a part property is called with the value the grid proposes
      for (const [, prop, , on, key] of CONTROLLED) {
        const propose = (props as Record<string, unknown>)[prop];
        if (name === on && typeof propose === 'function') propose((event as CustomEvent).detail[key], (event as CustomEvent).detail.change);
      }
      if (name === 'cell-edit' || name === 'rows-changed' || name === 'cells-changed') {
        lastPublished = grid.rows;
        props.onRowsChange?.(grid.rows);
      }
    };
    grid.addEventListener('cobalt-' + name, listener);
    onCleanup(() => grid.removeEventListener('cobalt-' + name, listener));
  }

  const passMethods = (g: CobaltGridElement<Data>) =>
    Object.fromEntries(ELEMENT_METHODS.map((n) => [n, (...a: unknown[]) => (g[n] as (...x: unknown[]) => unknown)(...a)])) as Pick<CobaltGridHandle, (typeof ELEMENT_METHODS)[number]>;

  const handle: CobaltGridHandle = {
    get element() {
      return grid;
    },
    get selectedRowIds() {
      return grid.selectedRowIds ?? new Set<RowId>();
    },
    set selectedRowIds(ids: Set<RowId>) {
      grid.selectedRowIds = ids;
    },
    setQuickSearch: (q) => grid.setQuickSearch(q),
    exportCSV: (o) => grid.exportCSV(o),
    exportJSON: (o) => grid.exportJSON(o),
    exportXLSX: (o) => grid.exportXLSX(o),
    exportPDF: (o) => grid.exportPDF(o),
    ...passMethods(grid),
    loadFromUrl: (url) => grid.loadFromUrl(url),
    hydrateFromHtmlTable: (t) => grid.hydrateFromHtmlTable(t),
    undo: () => grid.undo(),
    redo: () => grid.redo(),
  };
  untrack(() => props.ref)?.(handle);
  return grid;
}

export default CobaltGrid;
