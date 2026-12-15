import { h, render, type ComponentChildren, type Ref, type VNode } from 'preact';
import { forwardRef } from 'preact/compat';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ColumnDef, GridEngine, GridRow, MasterDetailConfig, ServerDataSource } from '@cobalt-grid/core';
import { warnOnce } from '@cobalt-grid/core/internal';
import { CONTROLLED, CONTROL_PROPS, ELEMENT_METHODS, EVENTS, FLAG_ATTRS, PART_PROPS, TAG, VALUE_ATTRS, handlerName, kebab } from './events.js';
import type { CellRendererParams, CobaltGridElement, CobaltGridHandle, ContextMenuParams, ControlProps, Data, EventDetails, GridImportOptions, LocaleText, MenuEntry, PartAttrs, PartProps, WebComponentTheme, SwipeActions, RowOptions } from './events.js';

export type { CellRendererParams, ContextMenuParams, GridImportOptions, LocaleText, MenuEntry, PasteResult, WebComponentTheme, CellEditDetail, SortChangeDetail, RowClickDetail, FilterChangeDetail, ZoomChangeDetail, CellsChangedDetail, RowSelectionChangeDetail, ExportDetail, ImportDetail, CellClickDetail, RowDblClickDetail, SelectionChangeDetail, PageChangeDetail, ColumnChangeDetail, ColumnFilterChangeDetail, GroupToggleDetail, ClipboardDetail, ScrollDetail, LoadDetail, LoadErrorDetail, MenuOpenDetail, CobaltGridHandle, SwipeActions, RefreshDetail, SwipeActionDetail, CellNotesChangeDetail, ChartChangeDetail, MergeChangeDetail, PivotDrillDownDetail, PivotTreeMapClickDetail, RowOptions, RowResizedDetail, FilterBoxDetail, RowsMovedDetail, RowsDragEndDetail, SavedFiltersChangeDetail, PropertyChangeDetail, SideBarChangeDetail, GanttShiftDetail, GanttScheduleDetail, GanttProgressDetail, ElementGanttAllow, PinnedAreaChangeDetail, CardMoveDetail, ItemEditDetail, ItemCreateDetail, ItemDeleteDetail } from './events.js';


type Camel<S extends string> = S extends `${infer A}-${infer B}` ? `${A}${Camel<Capitalize<B>>}` : S;
/** `cobalt-cell-edit` becomes the callback prop `onCobaltCellEdit`. */
type Handlers = { [K in keyof EventDetails as `on${Capitalize<Camel<K & string>>}`]?: (detail: EventDetails[K]) => void };

/** Draws the cells of one column. */
export type CellComponent = (params: CellRendererParams) => ComponentChildren;
/** Draws the panel of an expanded master-detail row. */
export type DetailComponent = (props: { row: GridRow<Data> }) => ComponentChildren;

export interface CobaltGridProps extends Handlers, ControlProps, PartAttrs, Partial<Omit<PartProps<Data>, 'fileImport'>> {
  /** Rows. Keep them in state and set it from `onRowsChange` to receive edits and row changes. */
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
  /** Class of the element. */
  class?: string;
  /** Any other attribute, such as `id` or `style`, goes to the element. */
  [attribute: string]: unknown;
}

type Hosted = { slot: string; Draw: (p: { arg: never }) => ComponentChildren };

function CobaltGridImpl(props: CobaltGridProps, ref: Ref<CobaltGridHandle>): VNode {
  const el = useRef<CobaltGridElement<Data> | null>(null);
  // True once the element module has loaded and the tag is upgraded. Properties
  // set before that would shadow the element's accessors, so we wait.
  const [ready, setReady] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  const lastPublished = useRef<unknown>(null);
  const detailSet = useRef(false);
  const setSources = useRef<{ merge?: unknown; server?: unknown; detail?: unknown }>({});

  useEffect(() => {
    let disposed = false;
    // The element module extends HTMLElement at load, so it can only run in a browser.
    void import('@cobalt-grid/web-components')
      .then(() => customElements.whenDefined(TAG))
      .then(() => {
        if (!disposed) setReady(true);
      });
    return () => {
      disposed = true;
    };
  }, []);

  // The `cells` and `detail` components are drawn into the cells the element hands over, with Preact's render
  const hosts = useRef(new Map<HTMLElement, Hosted>());
  const disown = (host: HTMLElement) => {
    if (!hosts.current.delete(host)) return;
    render(null, host);
  };
  const own = (slot: string, draw: (arg: never) => ComponentChildren) => (host: HTMLElement, arg: unknown) => {
    const had = hosts.current.get(host);
    if (had && had.slot !== slot) disown(host);
    // The same slot in the same cell keeps its component, so what is inside is updated and not made again
    const Draw = hosts.current.get(host)?.Draw ?? (({ arg: a }: { arg: never }) => draw(a) as VNode);
    hosts.current.set(host, { slot, Draw });
    render(h(Draw, { arg: arg as never }), host);
  };
  useEffect(() => () => [...hosts.current.keys()].forEach(disown), []);

  useLayoutEffect(() => {
    const grid = el.current;
    if (!grid) return;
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
  });

  // The engine goes in before the rows and columns, which would otherwise land in the element's own engine
  // With an engine the grid shows its data, so `rows` and `columns` are not applied.
  const engineOwnsData = () => {
    if (props.engine && (props.rows || props.columns)) warnOnce('engine-data', 'The `rows` and `columns` props are ignored when `engine` is given. The engine holds the data: set it on the engine.');
    return Boolean(props.engine);
  };
  const engineSet = useRef<GridEngine<Data> | undefined>(undefined);
  useEffect(() => {
    const grid = el.current;
    if (!ready || !grid || (!props.engine && !engineSet.current)) return;
    grid.engine = engineSet.current = props.engine;
  }, [ready, props.engine]);

  useEffect(() => {
    if (!ready || !el.current || !props.columns || engineOwnsData()) return;
    const cells = props.cells;
    // The component is read when it draws, so a changed `cells` reaches cells that are already mounted
    el.current.columns = props.columns.map((c) =>
      cells?.[c.key]
        ? { ...c, mountCell: own('cell-' + c.key, (p) => latest.current.cells?.[c.key]?.(p as CellRendererParams) ?? null), unmountCell: disown }
        : c,
    ) as ColumnDef<Data>[];
  }, [ready, props.columns, props.cells, props.engine]);

  useEffect(() => {
    const grid = el.current;
    if (ready && grid && (props.rowOptions || grid.rowOptions)) grid.rowOptions = props.rowOptions;
  }, [ready, props.rowOptions]);

  useEffect(() => {
    const grid = el.current;
    if (!ready || !grid) return;
    // Only what differs is set: a source set again loads again, and a prop taken away is undone
    const was = setSources.current;
    if (props.autoMergeColumns !== was.merge) grid.autoMergeColumns = props.autoMergeColumns ?? [];
    if (props.serverSide !== was.server) grid.serverSide = props.serverSide ?? null;
    if (props.masterDetail !== was.detail) grid.masterDetail = props.masterDetail;
    setSources.current = { merge: props.autoMergeColumns, server: props.serverSide, detail: props.masterDetail };
    if (props.detail) {
      grid.renderDetailRow = (row, host) => {
        own('detail', (r: GridRow<Data>) => (latest.current.detail ? h(latest.current.detail, { row: r }) : null))(host, row);
        return () => disown(host);
      };
      detailSet.current = true;
    } else if (detailSet.current) {
      grid.renderDetailRow = null;
      detailSet.current = false;
    }
  }, [ready, props.autoMergeColumns, props.serverSide, props.masterDetail, props.detail]);

  useEffect(() => {
    if (!ready || !el.current) return;
    el.current.contextMenuItems = props.contextMenuItems as never;
    el.current.columnDragImage = props.columnDragImage as never;
    el.current.swipeActions = props.swipeActions;
    el.current.onRefresh = props.onRefresh;
    el.current.localeText = props.localeText;
  }, [ready, props.contextMenuItems, props.columnDragImage, props.localeText, props.swipeActions, props.onRefresh]);

  useEffect(() => {
    if (!ready || !el.current) return;
    el.current.fileImport = props.fileImport ?? false;
    el.current.onBeforeExport = props.onBeforeExport;
    el.current.onAfterExport = props.onAfterExport;
  }, [ready, props.fileImport, props.onBeforeExport, props.onAfterExport]);

  // Parts write some of these back, so only the ones that changed are set
  const partSet = useRef<Record<string, unknown>>({});
  useEffect(() => {
    if (!ready || !el.current) return;
    for (const name of PART_PROPS) {
      if (props[name] === partSet.current[name]) continue;
      partSet.current[name] = props[name];
      (el.current as unknown as Record<string, unknown>)[name] = props[name];
    }
  }, [ready, ...PART_PROPS.map((name) => props[name])]);

  useEffect(() => {
    if (!ready || !el.current || !props.rows || engineOwnsData()) return;
    // Skip the array we just published through onRowsChange. It is already in the grid.
    if (props.rows === lastPublished.current) return;
    el.current.rows = props.rows;
  }, [ready, props.rows, props.engine]);

  // Events: each `cobalt-*` event calls its `onCobalt*` prop with the event detail
  useEffect(() => {
    const grid = el.current;
    if (!grid) return;
    const offs = EVENTS.map((name) => {
      const listener = (event: Event) => {
        const current = latest.current;
        const handler = current[handlerName(name)];
        if (typeof handler === 'function') handler((event as CustomEvent).detail);
        // The prop that controls a part property is called with the value the grid proposes
        for (const [, prop, , on, key] of CONTROLLED) {
          const propose = (current as Record<string, unknown>)[prop];
          if (name === on && typeof propose === 'function') propose((event as CustomEvent).detail[key], (event as CustomEvent).detail.change);
        }
        if (name === 'cell-edit' || name === 'rows-changed' || name === 'cells-changed') {
          lastPublished.current = grid.rows;
          current.onRowsChange?.(grid.rows);
        }
      };
      grid.addEventListener('cobalt-' + name, listener);
      return () => grid.removeEventListener('cobalt-' + name, listener);
    });
    return () => offs.forEach((off) => off());
  }, []);

  const need = (): CobaltGridElement<Data> => {
    if (!el.current) throw new Error('<CobaltGrid> is not mounted in a browser yet.');
    return el.current;
  };
  useImperativeHandle(
    ref,
    (): CobaltGridHandle => ({
      get element() {
        return el.current;
      },
      get selectedRowIds() {
        return el.current?.selectedRowIds ?? new Set();
      },
      set selectedRowIds(ids) {
        need().selectedRowIds = ids;
      },
      setQuickSearch: (q) => need().setQuickSearch(q),
      exportCSV: (o) => need().exportCSV(o),
      exportJSON: (o) => need().exportJSON(o),
      exportXLSX: (o) => need().exportXLSX(o),
      exportPDF: (o) => need().exportPDF(o),
      ...(Object.fromEntries(ELEMENT_METHODS.map((n) => [n, (...a: unknown[]) => (need()[n] as (...x: unknown[]) => unknown)(...a)])) as Pick<CobaltGridHandle, (typeof ELEMENT_METHODS)[number]>),
      loadFromUrl: (url) => need().loadFromUrl(url),
      hydrateFromHtmlTable: (t) => need().hydrateFromHtmlTable(t),
      undo: () => need().undo(),
      redo: () => need().redo(),
    }),
    [],
  );

  // Anything that is not a grid prop, such as `id`, `style` or `data-*`, falls through to the element
  const ownProps = new Set<string>([...VALUE_ATTRS, ...FLAG_ATTRS, 'rows', 'columns', 'autoMergeColumns', 'serverSide', 'masterDetail', 'rowOptions', 'engine', 'contextMenuItems', 'columnDragImage', 'localeText', 'cells', 'detail', 'onRowsChange', 'fileImport', 'onBeforeExport', 'onAfterExport', 'swipeActions', 'onRefresh', ...PART_PROPS, ...CONTROL_PROPS]);
  const attrs: Record<string, unknown> = { ref: el };
  for (const [key, value] of Object.entries(props)) {
    if (!ownProps.has(key) && !key.startsWith('onCobalt')) attrs[key] = value;
  }
  return h(TAG as never, attrs);
}

/** A ref to it gives the element's methods: `const grid = useRef<CobaltGridHandle>(null)`. */
export const CobaltGrid = forwardRef<CobaltGridHandle, CobaltGridProps>(CobaltGridImpl as never) as (props: CobaltGridProps & { ref?: Ref<CobaltGridHandle> }) => VNode;

export default CobaltGrid;
