import type { CellAddress, CellRange, ColumnDef, GridRow, GridState } from '@cobalt-grid/core';
import { cellFormatsPart, enterprisePart, textPart } from '@cobalt-grid/core/internal';
import type { CobaltGridApi, CobaltGridProps, ContextMenuParams, ExportFormat } from '../CobaltGrid.js';
import type { UseCobaltGridResult } from '../../hooks/useCobaltGrid.js';
import { chooseExport, type ExportOptions } from './exportSelection.js';
import { selectedRowRanges } from './copyRows.js';
import { pinMenuItems } from './pinMenus.js';
import { rowActionItems, rowMoveItems } from './rowActions.js';
import { fillFromEdge } from './fillEdge.js';
import { normalizeRect } from './layout.js';
import { ROW_RESIZE_STEP } from '@cobalt-grid/core/internal/lazy';
import type { MenuEntry } from './menuTree.js';
import type { Translate } from './locale.js';
import type { PasteMode, PasteSpecial } from './selectionExtras.js';

// The entries of the cell menu and the export menu. They load with the menus, which a menu cannot open without.

/** What the cell menu and the export menu act on. The grid makes it on each draw. */
export interface PopupHost<T> {
  engine: UseCobaltGridResult<T>['engine'];
  /** The state of the last draw */
  state: GridState<T>;
  /** The state now */
  latest: () => GridState<T>;
  props: CobaltGridProps<T>;
  api: CobaltGridApi<T>;
  t: Translate;
  copyText: (text: string) => Promise<boolean>;
  clipboardText: (range: CellRange, kind: 'copy' | 'cut', withHeaders?: boolean) => string | null;
  copySelectedRows: (headers: boolean) => Promise<boolean>;
  clearRanges: UseCobaltGridResult<T>['clearRanges'];
  withClipboard: (action: (c: Clipboard) => Promise<unknown>) => Promise<void>;
  pasteText: (text: string, special?: PasteMode | PasteSpecial, at?: { rowIndex: number; colIndex: number }) => unknown;
  /** Splits clipboard text into rows and cells */
  parseMatrix: (text: string) => string[][];
  /** Reads pasted text for a column, as a paste does */
  coerce: (raw: string, column: ColumnDef<T>) => unknown;
  deleteCells: (ranges: CellRange[]) => void;
  /** Fills `target` from `source`, as the fill handle does once its code has loaded */
  fill: (source: CellRange, target: CellRange) => void;
  /** Makes a row taller or shorter by pixels, or clears its height with `null` */
  resizeRow: (row: GridRow<T>, by: number | null) => void;
  insertRow: UseCobaltGridResult<T>['insertRow'];
  deleteRows: UseCobaltGridResult<T>['deleteRows'];
  openChart: (() => void) | null;
  exportAs: (format: ExportFormat, options?: ExportOptions) => Promise<void>;
  sheetItems: (rowIndex: number, colIndex: number) => MenuEntry[];
  contextMenuItems: CobaltGridProps<T>['contextMenuItems'];
  onPivotDrillDown: CobaltGridProps<T>['onPivotDrillDown'];
  prepareRowsForExport: UseCobaltGridResult<T>['prepareRowsForExport'];
}

/** The menu of a cell, with what `contextMenuItems` makes of it. */
/** `anchor` is the cell a right press left, when it replaced the selection. Without it the active cell is where "Select to here" starts. */
export function contextItems<T>(host: PopupHost<T>, rowIndex: number, colIndex: number, anchor?: CellAddress | null): MenuEntry[] {
  const { engine, props, api, t, copyText, clipboardText } = host;
  const s = host.latest();
  const range: CellRange =
    s.selectionRanges[s.selectionRanges.length - 1] ?? {
      start: { rowIndex, colIndex },
      end: { rowIndex, colIndex },
    };
  const write = (text: string) => {
    void copyText(text);
  };
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');
  const k = (letter: string) => (isMac ? `⌘${letter}` : `Ctrl+${letter}`);
  const items: MenuEntry[] = [
    {
      key: 'copy',
      label: t('copy'),
      icon: 'copy',
      shortcut: k('C'),
      onSelect: () => {
        const text = clipboardText(range, 'copy');
        if (text !== null) write(text);
      },
    },
    {
      key: 'copyWithHeaders',
      label: t('copyWithHeaders'),
      onSelect: () => {
        const text = clipboardText(range, 'copy', true);
        if (text !== null) write(text);
      },
    },
    ...(selectedRowRanges(s).length > 0
      ? [{ key: 'copyRows', label: t('copyRows'), onSelect: () => void host.copySelectedRows(false) }]
      : []),
    {
      key: 'cut',
      label: t('cut'),
      icon: 'cut',
      shortcut: k('X'),
      onSelect: () => {
        const text = clipboardText(range, 'cut');
        if (text === null) return;
        // Only clear once the clipboard holds the data
        void copyText(text).then((ok) => {
          if (ok) host.clearRanges([range], 'Cut', 'cut');
        });
      },
    },
    {
      key: 'paste',
      label: t('paste'),
      icon: 'paste',
      shortcut: k('V'),
      onSelect: () => {
        void host.withClipboard((c) => c.readText().then((text) => host.pasteText(text)));
      },
    },
    {
      key: 'pasteSpecial',
      label: t('pasteSpecial'),
      items: (['overwrite', 'update', 'insert'] as const).map((mode) => ({
        key: `paste${mode[0].toUpperCase()}${mode.slice(1)}`,
        label: t(mode === 'overwrite' ? 'pasteOverwrite' : mode === 'update' ? 'pasteUpdate' : 'pasteInsert'),
        disabled: s.readOnly,
        onSelect: () => {
          void host.withClipboard((c) => c.readText().then((text) => host.pasteText(text, mode)));
        },
      })).concat(
        (['pasteTranspose', 'pasteSkipBlanks'] as const).map((key) => ({
          key,
          label: t(key),
          disabled: s.readOnly,
          onSelect: () => {
            void host.withClipboard((c) => c.readText().then((text) => host.pasteText(text, key === 'pasteTranspose' ? { transpose: true } : { skipBlanks: true })));
          },
        }))
      ),
    },
    { key: 'clearCells', label: t('clearCells'), icon: 'trash', shortcut: 'Del', onSelect: () => host.deleteCells(s.selectionRanges) },
  ];
  // A click for Shift and click, which a finger cannot do. It shows when it would change the range.
  const from = anchor ?? s.activeCell;
  if (from && s.visibleRows.length > 0) {
    const to = normalizeRect({ start: from, end: { rowIndex, colIndex } });
    const now = normalizeRect(range);
    if (to.r0 !== now.r0 || to.r1 !== now.r1 || to.c0 !== now.c0 || to.c1 !== now.c1) {
      items.push({ kind: 'separator', key: 'separatorExtend' }, {
        key: 'selectToHere',
        label: t('selectToHere'),
        onSelect: () => {
          const addr: CellAddress = { rowIndex, colIndex, rowId: s.visibleRows[rowIndex]?.id, colKey: s.visibleColumns[colIndex]?.key };
          const prior = host.latest().selectionRanges.slice(0, -1);
          engine.batch(() => {
            engine.setActiveCell(from);
            engine.setSelectionRanges([...prior, { start: from, end: addr }]);
          });
        },
      });
    }
  }
  // A click for what the fill handle drags and Ctrl + D do. Each shows when the selection has more than one row or column along that way.
  if (props.enableFillHandle !== false && !s.readOnly) {
    const block = normalizeRect(range);
    const fills = (['down', 'up', 'right', 'left'] as const).flatMap((way) => {
      const fill = fillFromEdge(block, way);
      const key = `fill${way[0].toUpperCase()}${way.slice(1)}` as 'fillDown' | 'fillUp' | 'fillRight' | 'fillLeft';
      return fill ? [{ key, label: t(key), shortcut: way === 'down' ? k('D') : undefined, onSelect: () => host.fill(fill.source, fill.target) }] : [];
    });
    if (fills.length > 0) items.push({ kind: 'separator', key: 'separatorFill' }, ...fills);
  }
  const menuRow = s.visibleRows[rowIndex];
  if (menuRow?.kind === 'group' && !menuRow.total && menuRow.groupKey) {
    const key = menuRow.groupKey;
    items.unshift(
      { key: 'groupToggle', label: menuRow.isExpanded ? t('collapseGroup') : t('expandGroup'), onSelect: () => engine.toggleGroupExpanded(key) },
      { key: 'groupExpandAll', label: t('expandAllGroups'), onSelect: () => engine.expandAll() },
      { key: 'groupCollapseAll', label: t('collapseAllGroups'), onSelect: () => engine.collapseAll() },
      { kind: 'separator', key: 'separatorGroupRows' }
    );
  }
  const sse = s.serverSide.enabled ? engine.serverEditing() : null;
  if (!s.readOnly && menuRow && menuRow.kind !== 'group' && menuRow.kind !== 'detail' && (!sse || sse.add || sse.remove)) {
    // A flat server-side grid passes the row's place in the result. Grouped, the server decides.
    const rawAt = sse ? (s.grouping.columns.length > 0 ? -1 : rowIndex) : s.rawRows.findIndex((r) => r.id === menuRow.id);
    const doomed = s.selectedRowIds.has(menuRow.id) ? Array.from(s.selectedRowIds) : [menuRow.id];
    items.push({ kind: 'separator', key: 'separatorRows' });
    if (!sse || sse.add) {
      items.push(
        { key: 'insertRowAbove', label: t('insertRowAbove'), onSelect: () => host.insertRow(rawAt) },
        { key: 'insertRowBelow', label: t('insertRowBelow'), onSelect: () => host.insertRow(rawAt < 0 ? rawAt : rawAt + 1) }
      );
    }
    if (!sse || sse.remove) items.push({ key: 'deleteRows', label: t('deleteRows'), icon: 'trash', onSelect: () => host.deleteRows(doomed) });
    if (props.enableRowActions && !sse) items.push(...rowActionItems(host, menuRow));
    else if (props.enableRowDrag && !sse) items.push({ kind: 'separator', key: 'separatorRowActions' }, ...rowMoveItems(host, menuRow));
    if (props.enableRowResize && !sse) {
      const set = (by: number | null) => () => host.resizeRow(menuRow, by);
      items.push(
        { kind: 'separator', key: 'separatorRowHeight' },
        { key: 'rowTaller', label: t('rowTaller'), shortcut: 'Alt+Shift+PageUp', onSelect: set(ROW_RESIZE_STEP) },
        { key: 'rowShorter', label: t('rowShorter'), shortcut: 'Alt+Shift+PageDown', onSelect: set(-ROW_RESIZE_STEP) }
      );
      if (engine.getRowHeightOverrides().has(menuRow.id)) items.push({ key: 'rowResetHeight', label: t('rowResetHeight'), shortcut: 'Alt+Shift+Home', onSelect: set(null) });
    }
    const pins = pinMenuItems({ engine, props, t }, menuRow, s.selectedRowIds);
    if (pins.length > 0) items.push({ kind: 'separator', key: 'separatorPins' }, ...pins);
  }
  // The buttons a swipe shows, for a keyboard or screen reader user who cannot swipe
  const swipe = props.swipeActions;
  if (swipe && menuRow && menuRow.kind !== 'group' && menuRow.kind !== 'detail' && !menuRow.total) {
    const sp = { row: menuRow, rowIndex };
    const group = (side: string, list: typeof swipe.left) =>
      (list ?? []).filter((a) => a.visible?.(sp) !== false).map((a) => ({ key: `swipe-${side}-${a.key}`, label: a.label, danger: a.tone === 'danger', onSelect: () => a.onAction?.(sp) }));
    const acts = [...group('left', swipe.left), ...group('right', swipe.right)];
    if (acts.length > 0) items.push({ kind: 'separator', key: 'separatorSwipe' }, { key: 'swipeActions', label: t('swipeActionsLabel'), items: acts });
  }
  const pivotColumn = s.visibleColumns[colIndex];
  const { onPivotDrillDown, contextMenuItems } = host;
  if (onPivotDrillDown && s.pivot.enabled && menuRow && pivotColumn) {
    const records = enterprisePart.get()?.getPivotRecords(menuRow, pivotColumn) ?? [];
    if (records.length > 0) {
      items.push(
        { kind: 'separator', key: 'separatorPivot' },
        { key: 'pivotShowRecords', label: t('pivotShowRecords'), onSelect: () => onPivotDrillDown({ row: menuRow, column: pivotColumn, records, api }) }
      );
    }
  }
  if (host.openChart) {
    items.push({ kind: 'separator', key: 'separatorChart' }, { key: 'chartRange', label: t('chartRange'), icon: 'chart', onSelect: host.openChart });
  }
  // The click for what pulling the grid down does
  if (props.onRefresh) items.push({ kind: 'separator', key: 'separatorRefresh' }, { key: 'refresh', label: t('refreshNow'), onSelect: () => void props.onRefresh?.() });
  items.push(
    { kind: 'separator', key: 'separatorExport' },
    { key: 'exportXlsx', label: `${t('export')} ${t('exportXlsx')}`, icon: 'download', onSelect: () => host.exportAs('xlsx') },
    { key: 'exportCsv', label: `${t('export')} ${t('exportCsv')}`, onSelect: () => host.exportAs('csv') }
  );
  items.push(...host.sheetItems(rowIndex, colIndex));
  const formats = props.enableCellFormatting && !s.readOnly && !s.serverSide.enabled ? cellFormatsPart.get() : undefined;
  if (formats) {
    const toggle = (key: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'wrap', label: string, shortcut?: string): MenuEntry => ({ key: `format-${key}`, label, shortcut, onSelect: () => void formats.toggleFormat(engine, key) });
    items.push({ kind: 'separator', key: 'separatorFormat' }, {
      key: 'cellFormat',
      label: t('fmtBar'),
      items: [
        toggle('bold', t('fmtBold'), k('B')),
        toggle('italic', t('fmtItalic'), k('I')),
        toggle('underline', t('fmtUnderline'), k('U')),
        toggle('strikethrough', t('cfStrike')),
        toggle('wrap', t('fmtWrap')),
        { key: 'format-clear', label: t('fmtClear'), onSelect: () => void formats.formatSelection(engine, null) },
      ],
    });
  }
  const params = (): ContextMenuParams<T> => ({ row: s.visibleRows[rowIndex], column: s.visibleColumns[colIndex], rowIndex, colIndex, api });
  if (contextMenuItems) return contextMenuItems(params(), items);
  return items;
}

/** A table as Markdown. The writer loads with the text part, which the export menu asks for when it opens. */
function markdownOf<T>(rows: GridRow<T>[], columns: ColumnDef<T>[]): Promise<string> {
  return textPart.load().then((m) => m.exportToMarkdown(rows, columns));
}

/** The entries of the toolbar's export menu. */
export function exportItems<T>(host: PopupHost<T>): MenuEntry[] {
  const { t, exportAs } = host;
  const copyMarkdown = (rows: ExportOptions['rows']): void => {
    // The rows of a filter or sort that has not been applied yet are not the rows to copy
    if (host.engine.isLoadingParts() || host.engine.getPartError()) {
      host.engine.ready().then(() => copyMarkdown(rows), () => undefined);
      return;
    }
    const chosen = chooseExport(host.latest(), rows ? { rows } : undefined);
    const { onBeforeExport, onBeforeCopy } = host.props;
    const event = { format: 'markdown' as const, filename: 'grid-export', options: rows ? { rows } : {}, rowCount: chosen.rows.length, columnCount: chosen.columns.length };
    if (onBeforeExport?.(event) === false) return;
    const range: CellRange = {
      start: { rowIndex: 0, colIndex: 0 },
      end: { rowIndex: Math.max(chosen.rows.length - 1, 0), colIndex: Math.max(chosen.columns.length - 1, 0) },
    };
    void markdownOf(host.prepareRowsForExport(chosen.rows, chosen.columns), chosen.columns).then((text) => {
      if (onBeforeCopy?.({ text, range }) === false) return;
      return host.copyText(text);
    });
  };
  return [
    { label: t('exportXlsx'), icon: 'download', onSelect: () => exportAs('xlsx') },
    { label: t('exportCsv'), onSelect: () => exportAs('csv') },
    { label: t('exportJson'), onSelect: () => exportAs('json') },
    { label: t('exportPdf'), onSelect: () => exportAs('pdf') },
    { kind: 'separator' },
    { label: t('copyMarkdown'), icon: 'copy', onSelect: () => copyMarkdown(undefined) },
    ...(host.state.selectedRowIds.size > 0
      ? [
          { kind: 'separator' as const },
          { label: `${t('exportSelectedRows')}: ${t('exportXlsx')}`, icon: 'download' as const, onSelect: () => exportAs('xlsx', { rows: 'selected' }) },
          { label: `${t('exportSelectedRows')}: ${t('exportCsv')}`, onSelect: () => exportAs('csv', { rows: 'selected' }) },
          { label: `${t('exportSelectedRows')}: ${t('exportJson')}`, onSelect: () => exportAs('json', { rows: 'selected' }) },
          { label: `${t('exportSelectedRows')}: ${t('exportPdf')}`, onSelect: () => exportAs('pdf', { rows: 'selected' }) },
          { label: t('copySelectedMarkdown'), icon: 'copy' as const, onSelect: () => copyMarkdown('selected') },
        ]
      : []),
  ];
}
