<script lang="ts">
  import { mount, onMount, unmount } from 'svelte';
  import type { ColumnDef, GridRow, RowId } from '@cobalt-grid/core';
  import { warnOnce } from '@cobalt-grid/core/internal';
  import Slot from './Slot.svelte';
  import { CONTROLLED, CONTROL_PROPS, EVENTS, FLAG_ATTRS, PART_PROPS, TAG, VALUE_ATTRS, handlerName, kebab } from './events.js';
  import type { CobaltGridElement, Data } from './events.js';
  import type { CobaltGridProps } from './props.js';

  let {
    rows = $bindable(),
    columns,
    autoMergeColumns,
    serverSide,
    masterDetail,
    rowOptions,
    engine,
    contextMenuItems,
    columnDragImage,
    swipeActions,
    onRefresh,
    localeText,
    fileImport,
    onBeforeExport,
    onAfterExport,
    cells,
    detail,
    ...rest
  }: CobaltGridProps = $props();

  let el = $state<CobaltGridElement<Data> | null>(null);
  // True once the element module has loaded and the tag is upgraded. Properties
  // set before that would shadow the element's accessors, so we wait.
  let ready = $state(false);
  let lastPublished: unknown = null;
  let detailSet = false;
  let setSources: { merge?: unknown; server?: unknown; detail?: unknown } = {};

  onMount(() => {
    let disposed = false;
    // The element module extends HTMLElement at load, so it can only run in a browser.
    import('@cobalt-grid/web-components')
      .then(() => customElements.whenDefined(TAG))
      .then(() => {
        if (!disposed) ready = true;
      });
    return () => {
      disposed = true;
    };
  });

  const isHandler = (key: string) => key.startsWith('onCobalt') || CONTROL_PROPS.includes(key);
  const attrNames = new Set<string>([...VALUE_ATTRS, ...FLAG_ATTRS, ...PART_PROPS]);
  const passthrough = $derived(Object.fromEntries(Object.entries(rest).filter(([k]) => !attrNames.has(k) && !isHandler(k))));

  // Attributes
  $effect(() => {
    const grid = el;
    if (!grid) return;
    for (const name of VALUE_ATTRS) {
      const value = rest[name];
      if (value === undefined) grid.removeAttribute(kebab(name));
      else grid.setAttribute(kebab(name), String(value));
    }
    for (const name of FLAG_ATTRS) {
      if (rest[name]) grid.setAttribute(kebab(name), '');
      else grid.removeAttribute(kebab(name));
    }
    // A value with its event prop is controlled: the element proposes a change and the app applies it by passing the new value
    for (const [name, handler, attr] of CONTROLLED) {
      if (rest[name] !== undefined && typeof rest[handler] === 'function') grid.setAttribute(attr, '');
      else grid.removeAttribute(attr);
    }
  });

  // The `cells` and `detail` snippets are drawn into the cells the element hands over, with Svelte's mount
  const hosts = new Map<HTMLElement, { slot: string; box: { snippet: never; arg: unknown }; component: Record<string, unknown> }>();
  // `latest` is read each time the cell draws, so a changed snippet reaches cells that are already mounted
  const own = (slot: string, latest: () => unknown) => (host: HTMLElement, arg: unknown) => {
    const had = hosts.get(host);
    if (had && had.slot === slot) {
      had.box.snippet = latest() as never;
      had.box.arg = arg;
      return;
    }
    if (had) disown(host);
    const box = $state({ snippet: latest() as never, arg });
    hosts.set(host, { slot, box, component: mount(Slot, { target: host, props: { box } }) });
  };
  const disown = (host: HTMLElement) => {
    const had = hosts.get(host);
    if (!had) return;
    hosts.delete(host);
    void unmount(had.component);
  };

  // The engine goes in before the rows and columns, which would otherwise land in the element's own engine.
  // With an engine the grid shows its data, so `rows` and `columns` are not applied.
  let engineSet: unknown;
  $effect(() => {
    const grid = el;
    if (!ready || !grid || (!engine && !engineSet)) return;
    grid.engine = engineSet = engine;
  });

  const engineOwnsData = () => {
    if (engine && (rows || columns)) warnOnce('engine-data', 'The `rows` and `columns` props are ignored when `engine` is given. The engine holds the data: set it on the engine.');
    return Boolean(engine);
  };

  $effect(() => {
    if (!ready || !el || !columns || engineOwnsData()) return;
    el.columns = columns.map((c) =>
      cells?.[c.key] ? { ...c, mountCell: own(`cell-${c.key}`, () => cells?.[c.key]), unmountCell: disown } : c,
    ) as ColumnDef<Data>[];
  });

  $effect(() => {
    const grid = el;
    if (ready && grid && (rowOptions || grid.rowOptions)) grid.rowOptions = rowOptions;
  });

  $effect(() => {
    const grid = el;
    if (!ready || !grid) return;
    // Only what differs is set: a source set again loads again, and a prop taken away is undone
    if (autoMergeColumns !== setSources.merge) grid.autoMergeColumns = autoMergeColumns ?? [];
    if (serverSide !== setSources.server) grid.serverSide = serverSide ?? null;
    if (masterDetail !== setSources.detail) grid.masterDetail = masterDetail;
    setSources = { merge: autoMergeColumns, server: serverSide, detail: masterDetail };
    if (detail) {
      grid.renderDetailRow = (row, host) => {
        own('detail', () => detail)(host, { row });
        return () => disown(host);
      };
      detailSet = true;
    } else if (detailSet) {
      grid.renderDetailRow = null;
      detailSet = false;
    }
  });

  $effect(() => {
    if (!ready || !el) return;
    el.contextMenuItems = contextMenuItems as never;
    el.columnDragImage = columnDragImage as never;
    el.swipeActions = swipeActions;
    el.onRefresh = onRefresh;
    el.localeText = localeText;
  });

  $effect(() => {
    if (!ready || !el) return;
    el.fileImport = fileImport ?? false;
    el.onBeforeExport = onBeforeExport;
    el.onAfterExport = onAfterExport;
  });

  // Parts write some of these back, so only the ones that changed are set
  const partSet: Record<string, unknown> = {};
  $effect(() => {
    if (!ready || !el) return;
    for (const name of PART_PROPS) {
      const value = (rest as Record<string, unknown>)[name];
      if (value === partSet[name]) continue;
      partSet[name] = value;
      (el as unknown as Record<string, unknown>)[name] = value;
    }
  });

  $effect(() => {
    const grid = el;
    if (!ready || !grid || !rows || engineOwnsData()) return;
    // Skip the array we just published through bind:rows. It is already in the grid.
    if (rows === lastPublished) return;
    grid.rows = rows;
  });

  const publishRows = () => {
    if (!el) return;
    const next = el.rows;
    lastPublished = next;
    rows = next;
  };

  // Events: each `cobalt-*` event calls its `onCobalt*` prop with the event detail
  $effect(() => {
    const grid = el;
    if (!grid) return;
    const offs = EVENTS.map((name) => {
      const listener = (event: Event) => {
        const handler = rest[handlerName(name)];
        if (typeof handler === 'function') handler((event as CustomEvent).detail);
        // The prop that controls a part property is called with the value the grid proposes
        for (const [, prop, , on, key] of CONTROLLED) {
          const propose = rest[prop];
          if (name === on && typeof propose === 'function') propose((event as CustomEvent).detail[key], (event as CustomEvent).detail.change);
        }
        if (name === 'cell-edit' || name === 'rows-changed' || name === 'cells-changed') publishRows();
      };
      grid.addEventListener('cobalt-' + name, listener);
      return () => grid.removeEventListener('cobalt-' + name, listener);
    });
    return () => offs.forEach((off) => off());
  });

  const need = (): CobaltGridElement<Data> => {
    if (!el) throw new Error('<CobaltGrid> is not mounted in a browser yet.');
    return el;
  };
  /** The raw `<cobalt-grid>` element, or null before the client has mounted it. */
  export const getElement = () => el;
  export const getSelectedRowIds = (): Set<RowId> => (el ? el.selectedRowIds : new Set<RowId>());
  export const setSelectedRowIds = (ids: Set<RowId>) => void (need().selectedRowIds = ids);
  export const setQuickSearch = (q: string) => need().setQuickSearch(q);
  export const exportCSV = (o?: Parameters<CobaltGridElement<Data>['exportCSV']>[0]) => need().exportCSV(o);
  export const exportJSON = (o?: Parameters<CobaltGridElement<Data>['exportJSON']>[0]) => need().exportJSON(o);
  export const exportXLSX = (o?: Parameters<CobaltGridElement<Data>['exportXLSX']>[0]) => need().exportXLSX(o);
  export const exportPDF = (o?: Parameters<CobaltGridElement<Data>['exportPDF']>[0]) => need().exportPDF(o);
  export const exportJSONL = (o?: Parameters<CobaltGridElement<Data>['exportJSONL']>[0]) => need().exportJSONL(o);
  export const exportArrow = (o?: Parameters<CobaltGridElement<Data>['exportArrow']>[0]) => need().exportArrow(o);
  export const exportParquet = (o?: Parameters<CobaltGridElement<Data>['exportParquet']>[0]) => need().exportParquet(o);
  export const exportXML2003 = (o?: Parameters<CobaltGridElement<Data>['exportXML2003']>[0]) => need().exportXML2003(o);
  export const exportInBackground = (o: Parameters<CobaltGridElement<Data>['exportInBackground']>[0]) => need().exportInBackground(o);
  export const exportAs = (f: Parameters<CobaltGridElement<Data>['exportAs']>[0], o?: Parameters<CobaltGridElement<Data>['exportAs']>[1]) => need().exportAs(f, o);
  export const print = (o?: Parameters<CobaltGridElement<Data>['print']>[0]) => need().print(o);
  export const importFile = (f: Blob, o?: Parameters<CobaltGridElement<Data>['importFile']>[1]) => need().importFile(f, o);
  export const showPopup = (...a: Parameters<CobaltGridElement<Data>['showPopup']>) => need().showPopup(...a);
  export const hidePopup = (...a: Parameters<CobaltGridElement<Data>['hidePopup']>) => need().hidePopup(...a);
  export const createChart = (...a: Parameters<CobaltGridElement<Data>['createChart']>) => need().createChart(...a);
  export const updateChart = (...a: Parameters<CobaltGridElement<Data>['updateChart']>) => need().updateChart(...a);
  export const removeChart = (...a: Parameters<CobaltGridElement<Data>['removeChart']>) => need().removeChart(...a);
  export const openChartBuilder = (...a: Parameters<CobaltGridElement<Data>['openChartBuilder']>) => need().openChartBuilder(...a);
  export const showPivotRecords = (...a: Parameters<CobaltGridElement<Data>['showPivotRecords']>) => need().showPivotRecords(...a);
  export const openChat = (...a: Parameters<CobaltGridElement<Data>['openChat']>) => need().openChat(...a);
  export const closeChat = (...a: Parameters<CobaltGridElement<Data>['closeChat']>) => need().closeChat(...a);
  export const openSideBar = (...a: Parameters<CobaltGridElement<Data>['openSideBar']>) => need().openSideBar(...a);
  export const closeSideBar = (...a: Parameters<CobaltGridElement<Data>['closeSideBar']>) => need().closeSideBar(...a);
  export const getSideBarPanel = (...a: Parameters<CobaltGridElement<Data>['getSideBarPanel']>) => need().getSideBarPanel(...a);
  export const openDevtools = (...a: Parameters<CobaltGridElement<Data>['openDevtools']>) => need().openDevtools(...a);
  export const closeDevtools = (...a: Parameters<CobaltGridElement<Data>['closeDevtools']>) => need().closeDevtools(...a);
  export const setPinnedArea = (...a: Parameters<CobaltGridElement<Data>['setPinnedArea']>) => need().setPinnedArea(...a);
  export const find = (...a: Parameters<CobaltGridElement<Data>['find']>) => need().find(...a);
  export const findNext = (...a: Parameters<CobaltGridElement<Data>['findNext']>) => need().findNext(...a);
  export const findPrevious = (...a: Parameters<CobaltGridElement<Data>['findPrevious']>) => need().findPrevious(...a);
  export const closeFind = (...a: Parameters<CobaltGridElement<Data>['closeFind']>) => need().closeFind(...a);
  export const addRangeHighlight = (h: Parameters<CobaltGridElement<Data>['addRangeHighlight']>[0]) => need().addRangeHighlight(h);
  export const removeRangeHighlight = (id: string) => need().removeRangeHighlight(id);
  export const clearRangeHighlights = () => need().clearRangeHighlights();
  export const loadFromUrl = (url: string) => need().loadFromUrl(url);
  export const hydrateFromHtmlTable = (t: HTMLTableElement) => need().hydrateFromHtmlTable(t);
  export const undo = () => need().undo();
  export const redo = () => need().redo();
</script>

<cobalt-grid bind:this={el} {...passthrough}></cobalt-grid>
