'use client';
import { createElement, forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import type { ColumnDef, GridEngine, GridRow, MasterDetailConfig, ServerDataSource } from '@cobalt-grid/core';
import type { ElementColumn } from '@cobalt-grid/web-components';
import { CONTROLLED, ELEMENT_METHODS, EVENTS, PART_PROPS, TAG, handlerName } from './events.js';
import type { CellRendererParams, CellsChangedDetail, CobaltGridElement, CobaltGridHandle, ColumnDragOutsideDetail, ContextMenuParams, ControlProps, Data, EventDetails, GridImportOptions, ImportDetail, LocaleText, MenuEntry, PartAttrs, PartProps, PasteResult, PinnedAreaChangeDetail, PivotDrillDownDetail, RowOptions, SwipeActions, WebComponentTheme } from './events.js';

type Camel<S extends string> = S extends `${infer A}-${infer B}` ? `${A}${Camel<Capitalize<B>>}` : S;
/** `cobalt-cell-edit` becomes the callback prop `onCobaltCellEdit`. */
type Handlers = { [K in keyof EventDetails as `on${Capitalize<Camel<K & string>>}`]?: (detail: EventDetails[K]) => void };

/** A column of the light grid. `cellRenderer` draws its cells with React. */
export type CobaltGridLiteColumn<T = Data> = ElementColumn<T> & {
  /** Draws this column's cells with React. Hooks and context from your app work in it. */
  cellRenderer?: (params: CellRendererParams<T>) => ReactNode;
};

/** What the ref of `CobaltGridLite` gives: the methods of the element, and its `gridEngine`. */
export interface CobaltGridLiteHandle<T extends Data = Data> extends CobaltGridHandle<T> {
  /** The engine the element holds, or `null` before the client has mounted it. */
  readonly gridEngine: GridEngine<T> | null;
}

interface OwnProps extends Handlers, ControlProps, PartAttrs, Partial<Omit<PartProps<Data>, 'fileImport'>> {
  /** Rows. */
  rows?: Array<Data | GridRow<Data>>;
  columns?: CobaltGridLiteColumn<Data>[];
  /** An engine you made. The grid shows it and never destroys it. `rows` and `columns` are ignored while it is given. */
  engine?: GridEngine<Data>;
  theme?: WebComponentTheme;
  /** A number is pixels. A string is a CSS length. */
  height?: number | string;
  className?: string;
  style?: CSSProperties;
  dir?: 'ltr' | 'rtl' | 'auto';
  locale?: string;
  currency?: string;
  rowHeight?: number;
  zoom?: number;
  quickSearch?: string;
  /** `true` pages the rows. An object sets `pageSize` as well. */
  pagination?: boolean | { pageSize?: number };
  pageSize?: number;
  /** URL the element loads rows from. */
  src?: string;
  nonce?: string;
  tabBehavior?: 'cells' | 'leave';
  columnResizeMode?: 'live' | 'onRelease';
  localeText?: Partial<LocaleText>;
  /** Makes every cell editable. */
  editable?: boolean;
  readOnly?: boolean;
  showFormulaBar?: boolean;
  showFloatingFilters?: boolean;
  showGroupPanel?: boolean;
  enableContextMenu?: boolean;
  enableRowSelection?: boolean;
  /** Lets the user zoom. */
  enableZoom?: boolean;
  /** `false` takes the fill handle away. */
  enableFillHandle?: boolean;
  enableCharts?: boolean;
  enableFind?: boolean;
  enablePivotSwitch?: boolean;
  enableCellNotes?: boolean;
  enableMergeCells?: boolean;
  enableCellFormatting?: boolean;
  exportMenu?: boolean;
  undoButtons?: boolean;
  pullToRefresh?: boolean;
  userColumns?: boolean;
  columnEvents?: boolean;
  undoColumnChanges?: boolean;
  highlightHoveredColumn?: boolean;
  autoHeight?: boolean;
  hideHeader?: boolean;
  rowResize?: boolean;
  pageScroll?: boolean;
  alwaysShowScrollbars?: boolean;
  scrollAxisLock?: boolean;
  hideFocusOutline?: boolean;
  stateMarks?: boolean;
  trackDataMutations?: boolean;
  resizablePinnedAreas?: boolean;
  pivotPanel?: boolean;
  pivotTreeMap?: boolean;
  pivotDrillDown?: boolean;
  autoMergeColumns?: string[];
  serverSide?: ServerDataSource<Data>;
  masterDetail?: Partial<MasterDetailConfig<Data>>;
  rowOptions?: RowOptions<Data>;
  fileImport?: boolean | GridImportOptions<Data>;
  swipeActions?: SwipeActions<Data>;
  contextMenuItems?: (params: ContextMenuParams, defaults: MenuEntry[]) => MenuEntry[];
  columnDragImage?: (params: { column: ColumnDef<Data> }) => HTMLElement | string | null | undefined;
  /** Draws the panel of an expanded master-detail row with React. It turns master-detail on. */
  renderDetailRow?: (row: GridRow<Data>) => ReactNode;
  /** Called when a finger pulls the grid down at the top and lets go. The busy mark stays until the returned promise settles. */
  onRefresh?: () => void | Promise<unknown>;
  onBeforeExport?: CobaltGridElement<Data>['onBeforeExport'];
  onAfterExport?: CobaltGridElement<Data>['onAfterExport'];
  /** Called with the changes of a cell edit, a paste, a clear, a fill, an undo or a row change, and where they came from. */
  onCellValueChanged?: (changes: CellsChangedDetail['changes'], source: CellsChangedDetail['source']) => void;
  onRowClicked?: (row: GridRow<Data>, rowIndex: number) => void;
  onRowDoubleClicked?: (row: GridRow<Data>, rowIndex: number) => void;
  onRowsChanged?: (event: EventDetails['cobalt-rows-changed']) => void;
  onZoomChange?: (zoom: number) => void;
  onPasteResult?: (result: PasteResult) => void;
  onPinnedAreaChange?: (event: PinnedAreaChangeDetail) => void;
  onPivotDrillDown?: (params: PivotDrillDownDetail) => void;
  onImport?: (result: ImportDetail) => void;
  onColumnDragOutside?: (event: ColumnDragOutsideDetail) => void;
}

/** The props of `CobaltGridLite`. Anything else, such as `id`, `title` or `data-*`, goes to the element. */
export type CobaltGridLiteProps = OwnProps & Omit<HTMLAttributes<HTMLElement>, keyof OwnProps | 'children'>;

/** A prop, the attribute it sets on the element and how its value is written. */
type AttrSpec = readonly [prop: keyof OwnProps, attr: string, kind: 'value' | 'flag' | 'off'];
const ATTRS: readonly AttrSpec[] = [
  ['theme', 'theme', 'value'],
  ['dir', 'dir', 'value'],
  ['locale', 'locale', 'value'],
  ['currency', 'currency', 'value'],
  ['rowHeight', 'row-height', 'value'],
  ['zoom', 'zoom', 'value'],
  ['quickSearch', 'quick-search', 'value'],
  ['pageSize', 'page-size', 'value'],
  ['src', 'src', 'value'],
  ['nonce', 'nonce', 'value'],
  ['tabBehavior', 'tab-behavior', 'value'],
  ['columnResizeMode', 'column-resize-mode', 'value'],
  ['editable', 'editable', 'flag'],
  ['readOnly', 'read-only', 'flag'],
  ['showFormulaBar', 'formula-bar', 'flag'],
  ['showFloatingFilters', 'floating-filters', 'flag'],
  ['showGroupPanel', 'group-panel', 'flag'],
  ['enableContextMenu', 'context-menu', 'flag'],
  ['enableRowSelection', 'row-selection', 'flag'],
  ['enableZoom', 'zoom-control', 'flag'],
  ['enableFillHandle', 'no-fill-handle', 'off'],
  ['enableCharts', 'enable-charts', 'flag'],
  ['enableFind', 'enable-find', 'flag'],
  ['enablePivotSwitch', 'enable-pivot-switch', 'flag'],
  ['enableCellNotes', 'enable-cell-notes', 'flag'],
  ['enableMergeCells', 'enable-merge-cells', 'flag'],
  ['enableCellFormatting', 'enable-cell-formatting', 'flag'],
  ['exportMenu', 'export-menu', 'flag'],
  ['undoButtons', 'undo-buttons', 'flag'],
  ['pullToRefresh', 'pull-to-refresh', 'flag'],
  ['userColumns', 'user-columns', 'flag'],
  ['columnEvents', 'column-events', 'flag'],
  ['undoColumnChanges', 'undo-column-changes', 'flag'],
  ['highlightHoveredColumn', 'highlight-hovered-column', 'flag'],
  ['autoHeight', 'auto-height', 'flag'],
  ['hideHeader', 'hide-header', 'flag'],
  ['rowResize', 'row-resize', 'flag'],
  ['pageScroll', 'page-scroll', 'flag'],
  ['alwaysShowScrollbars', 'always-show-scrollbars', 'flag'],
  ['scrollAxisLock', 'scroll-axis-lock', 'flag'],
  ['hideFocusOutline', 'hide-focus-outline', 'flag'],
  // A value, not a flag: false must reach the element as state-marks="false" to switch the default cues off
  ['stateMarks', 'state-marks', 'value'],
  ['trackDataMutations', 'track-data-mutations', 'flag'],
  ['resizablePinnedAreas', 'resizable-pinned-areas', 'flag'],
  ['pivotPanel', 'pivot-panel', 'flag'],
  ['pivotTreeMap', 'pivot-tree-map', 'flag'],
  ['pivotDrillDown', 'pivot-drill-down', 'flag'],
];
/** Props that are not attributes of the element and are not passed on to it. */
const OTHER_OWN = ['rows', 'columns', 'engine', 'height', 'className', 'style', 'pagination', 'localeText', 'autoMergeColumns', 'serverSide', 'masterDetail', 'rowOptions', 'fileImport', 'swipeActions', 'contextMenuItems', 'columnDragImage', 'renderDetailRow', 'onRefresh', 'onBeforeExport', 'onAfterExport', 'onCellValueChanged', 'onRowClicked', 'onRowDoubleClicked', 'onRowsChanged', 'onZoomChange', 'onPasteResult', 'onPinnedAreaChange', 'onPivotDrillDown', 'onImport', 'onColumnDragOutside'];
const OWN = new Set<string>([...ATTRS.map((a) => a[0]), ...OTHER_OWN, ...PART_PROPS, ...CONTROLLED.map((c) => c[1])]);

/** The attributes the props ask for. The same on the server and in the first render in a browser, so it hydrates. */
function attributesOf(props: CobaltGridLiteProps): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, attr, kind] of ATTRS) {
    const value = props[name];
    if (kind === 'value') {
      if (value !== undefined) out[attr] = String(value);
    } else if (kind === 'flag' ? value : value === false) out[attr] = '';
  }
  const { height, pagination, pageSize } = props;
  if (height !== undefined) out.height = typeof height === 'number' ? `${height}px` : height;
  if (pagination) out.pagination = '';
  if (typeof pagination === 'object' && pagination.pageSize !== undefined && pageSize === undefined) out['page-size'] = String(pagination.pageSize);
  // A value with its event prop is controlled: the element proposes a change and the app applies it by passing the new value
  for (const [name, handler, attr] of CONTROLLED) {
    if (props[name] !== undefined && typeof props[handler] === 'function') out[attr] = '';
  }
  return out;
}

type Hosted = { id: number; slot: string; arg: unknown; box: HTMLElement };
/** Draws one cell or panel. A component, so the hooks of the app's renderer belong to the cell. */
function Draw({ render, arg }: { render: (arg: never) => ReactNode; arg: never }): ReactNode {
  return render(arg);
}

// A layout effect warns on the server in React 18.2 and earlier
const useLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function CobaltGridLiteImpl(props: CobaltGridLiteProps, ref: Ref<CobaltGridLiteHandle>) {
  const el = useRef<CobaltGridElement<Data> | null>(null);
  // True once the element module has loaded and the tag is upgraded. Properties
  // set before that would shadow the element's accessors, so we wait.
  const [ready, setReady] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  const [first] = useState(() => attributesOf(props));
  const applied = useRef(first);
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

  // The cells and the detail panel are drawn into the hosts the element hands over, each through a portal
  const hosts = useRef(new Map<HTMLElement, Hosted>());
  const nextId = useRef(0);
  const alive = useRef(true);
  const [, draw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const disown = useCallback((host: HTMLElement) => {
    const had = hosts.current.get(host);
    if (!had) return;
    hosts.current.delete(host);
    had.box.remove();
    if (alive.current) draw();
  }, []);
  const own = useCallback(
    (slot: string) => (host: HTMLElement, arg: unknown) => {
      const had = hosts.current.get(host);
      // The same slot in the same cell keeps its key, so the component inside is updated and not made again
      const kept = had?.slot === slot ? had : undefined;
      if (had && !kept) disown(host);
      // The element empties a cell when it changes column, so the portal has a box of its own to keep React's nodes in
      const box = kept?.box ?? host.ownerDocument.createElement('span');
      box.style.display = 'contents';
      if (box.parentNode !== host) host.appendChild(box);
      hosts.current.set(host, { id: kept?.id ?? nextId.current++, slot, arg, box });
      if (alive.current) draw();
    },
    [disown],
  );
  useEffect(() => () => [...hosts.current.keys()].forEach(disown), [disown]);

  useLayout(() => {
    const grid = el.current;
    const next = attributesOf(props);
    const before = applied.current;
    applied.current = next;
    if (!grid) return;
    // Only what changed is written, so an attribute the element changed itself, such as `zoom`, is not put back
    for (const [name, value] of Object.entries(next)) if (before[name] !== value) grid.setAttribute(name, value);
    for (const name of Object.keys(before)) if (!(name in next)) grid.removeAttribute(name);
  });

  // The engine goes in before the rows and columns, which would otherwise land in the element's own engine
  const engineSet = useRef<GridEngine<Data> | undefined>(undefined);
  useEffect(() => {
    const grid = el.current;
    if (!ready || !grid || (!props.engine && !engineSet.current)) return;
    grid.engine = engineSet.current = props.engine;
  }, [ready, props.engine]);

  useEffect(() => {
    if (!ready || !el.current || !props.columns || props.engine) return;
    el.current.columns = props.columns.map((c) => {
      if (!c.cellRenderer) return c;
      const { cellRenderer: _drawn, ...rest } = c;
      // The renderer is read when it draws, so a changed one reaches cells that are already mounted
      return { ...rest, mountCell: own('cell-' + c.key), unmountCell: disown };
    }) as ColumnDef<Data>[];
  }, [ready, props.columns, props.engine, own, disown]);

  useEffect(() => {
    const grid = el.current;
    if (ready && grid && (props.rowOptions || grid.rowOptions)) grid.rowOptions = props.rowOptions;
  }, [ready, props.rowOptions]);

  const hasDetail = Boolean(props.renderDetailRow);
  useEffect(() => {
    const grid = el.current;
    if (!ready || !grid) return;
    // Only what differs is set: a source set again loads again, and a prop taken away is undone
    const was = setSources.current;
    if (props.autoMergeColumns !== was.merge) grid.autoMergeColumns = props.autoMergeColumns ?? [];
    if (props.serverSide !== was.server) grid.serverSide = props.serverSide ?? null;
    if (props.masterDetail !== was.detail) grid.masterDetail = props.masterDetail;
    setSources.current = { merge: props.autoMergeColumns, server: props.serverSide, detail: props.masterDetail };
    if (hasDetail) {
      grid.renderDetailRow = (row, host) => {
        own('detail')(host, row);
        return () => disown(host);
      };
      detailSet.current = true;
    } else if (detailSet.current) {
      grid.renderDetailRow = null;
      detailSet.current = false;
    }
  }, [ready, props.autoMergeColumns, props.serverSide, props.masterDetail, hasDetail, own, disown]);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ...PART_PROPS.map((name) => props[name])]);

  useEffect(() => {
    if (!ready || !el.current || !props.rows || props.engine) return;
    el.current.rows = props.rows;
  }, [ready, props.rows, props.engine]);

  // Events: each `cobalt-*` event calls its `onCobalt*` prop with the event detail, and the callback of the same job in `CobaltGrid`
  useEffect(() => {
    const grid = el.current;
    if (!grid) return;
    const offs = EVENTS.map((name) => {
      const listener = (event: Event) => {
        const current = latest.current;
        const detail = (event as CustomEvent).detail;
        const handler = current[handlerName(name) as keyof CobaltGridLiteProps];
        if (typeof handler === 'function') handler(detail);
        // The prop that controls a part property is called with the value the grid proposes
        for (const [, prop, , on, key] of CONTROLLED) {
          if (name === on) current[prop]?.(detail[key], detail.change);
        }
        const rowOf = (): GridRow<Data> => grid.gridEngine.getRowById(detail.rowId) ?? ({ id: detail.rowId, data: detail.row } as GridRow<Data>);
        if (name === 'cells-changed') current.onCellValueChanged?.(detail.changes, detail.source);
        else if (name === 'row-click') current.onRowClicked?.(rowOf(), detail.rowIndex);
        else if (name === 'row-dblclick') current.onRowDoubleClicked?.(rowOf(), detail.rowIndex);
        else if (name === 'rows-changed') current.onRowsChanged?.(detail);
        else if (name === 'zoom-change') current.onZoomChange?.(detail.zoom);
        else if (name === 'paste') current.onPasteResult?.(detail);
        else if (name === 'pinned-area-change') current.onPinnedAreaChange?.(detail);
        else if (name === 'pivot-drill-down') current.onPivotDrillDown?.(detail);
        else if (name === 'import') current.onImport?.(detail);
        else if (name === 'column-drag-outside') current.onColumnDragOutside?.(detail);
      };
      grid.addEventListener('cobalt-' + name, listener);
      return () => grid.removeEventListener('cobalt-' + name, listener);
    });
    return () => offs.forEach((off) => off());
  }, []);

  const need = (): CobaltGridElement<Data> => {
    if (!el.current) throw new Error('<CobaltGridLite> is not mounted in a browser yet.');
    return el.current;
  };
  useImperativeHandle(
    ref,
    (): CobaltGridLiteHandle => ({
      get element() {
        return el.current;
      },
      get gridEngine() {
        return el.current?.gridEngine ?? null;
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

  // Anything that is not a grid prop, such as `id`, `title` or `data-*`, falls through to the element
  const attrs: Record<string, unknown> = { ref: el, ...first };
  if (props.className) attrs.class = props.className;
  if (props.style) attrs.style = props.style;
  for (const [key, value] of Object.entries(props)) {
    if (!OWN.has(key) && !key.startsWith('onCobalt')) attrs[key] = value;
  }
  const slotted = [...hosts.current.values()].map(({ id, slot, arg, box }) => {
    const render = slot === 'detail' ? latest.current.renderDetailRow : latest.current.columns?.find((c) => 'cell-' + c.key === slot)?.cellRenderer;
    return createPortal(createElement(Draw, { render: (render ?? (() => null)) as never, arg: arg as never }), box, String(id));
  });
  return createElement(TAG, attrs, ...slotted);
}

/**
 * The grid as the `<cobalt-grid>` element, in a React component of about 3 kB. The element loads when the component mounts in a browser.
 * A ref gives the element's methods and its `gridEngine`.
 */
export const CobaltGridLite = forwardRef<CobaltGridLiteHandle, CobaltGridLiteProps>(CobaltGridLiteImpl as never);
