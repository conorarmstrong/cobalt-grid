import type { GridRow, RowId } from '@cobalt-grid/core';
import { setFieldValue } from '@cobalt-grid/core/internal';
import type { PopupHost } from './popupMenus.js';
import type { MenuEntry } from './menuTree.js';

// The row entries of the cell menu: cut, paste rows and step a row. They load with the menus.

const plain = (row: GridRow<unknown> | undefined): boolean => !!row && row.kind !== 'group' && row.kind !== 'detail' && !row.total;

/** The records of pasted text, one for each line, read into the visible columns from the first. */
export function recordsFromText<T>(text: string, host: PopupHost<T>): T[] {
  const columns = host.latest().visibleColumns;
  return host.parseMatrix(text)
    .filter((cells) => cells.some((c) => c.trim() !== ''))
    .map((cells) => {
      let data = {} as T;
      cells.forEach((raw, i) => {
        const col = columns[i];
        if (!col || raw === '') return;
        data = setFieldValue(data, col.field ?? col.key, host.coerce(raw, col));
      });
      return data;
    });
}

/** Cut rows, paste rows above or below and move the row up or down, for the row the menu opened on. */
export function rowActionItems<T>(host: PopupHost<T>, menuRow: GridRow<T>): MenuEntry[] {
  const { engine, t } = host;
  const s = host.latest();
  const picked: RowId[] = s.selectedRowIds.has(menuRow.id) ? Array.from(s.selectedRowIds) : [menuRow.id];
  const rawAt = s.rawRows.findIndex((r) => r.id === menuRow.id);

  const cut = () => {
    const last = s.visibleColumns.length - 1;
    const parts: string[] = [];
    s.visibleRows.forEach((row, i) => {
      if (!picked.includes(row.id) || !plain(row as GridRow<unknown>)) return;
      const text = host.clipboardText({ start: { rowIndex: i, colIndex: 0 }, end: { rowIndex: i, colIndex: last } }, 'copy');
      if (text !== null) parts.push(text);
    });
    if (parts.length === 0) return;
    // Only remove once the clipboard holds the rows
    void host.copyText(parts.join('\n')).then((ok) => {
      if (ok) host.deleteRows(picked);
    });
  };

  const paste = (below: boolean) => {
    void host.withClipboard((c) =>
      c.readText().then((text) => {
        const records = recordsFromText(text, host);
        if (records.length === 0) return;
        engine.applyTransaction({ add: records, addIndex: rawAt < 0 ? undefined : below ? rawAt + 1 : rawAt, source: 'paste' });
      })
    );
  };

  return [
    { kind: 'separator', key: 'separatorRowActions' },
    { key: 'cutRows', label: t('cutRows'), icon: 'cut', onSelect: cut },
    { key: 'pasteRowsAbove', label: t('pasteRowsAbove'), icon: 'paste', onSelect: () => paste(false) },
    { key: 'pasteRowsBelow', label: t('pasteRowsBelow'), icon: 'paste', onSelect: () => paste(true) },
    ...rowMoveItems(host, menuRow),
  ];
}

/** Move row up and down, for the row the menu opened on. A click does what a row drag and Alt + Shift + Up and Down do. */
export function rowMoveItems<T>(host: PopupHost<T>, menuRow: GridRow<T>): MenuEntry[] {
  const { engine, t } = host;
  const s = host.latest();
  const locked = (row: GridRow<T> | undefined) => !row || host.props.isRowLocked?.(row) === true;
  // Stepping a row changes the stored order, which a sort or a group hides, and a server owns
  const free = s.sortModel.length === 0 && s.grouping.columns.length === 0 && !s.serverSide.enabled;
  const here = s.visibleRows.findIndex((r) => r.id === menuRow.id);
  const step = (dir: -1 | 1) => {
    const target = s.visibleRows[here + dir];
    if (target && plain(target as GridRow<unknown>)) engine.moveRow(menuRow.id, target.id, 'ui');
  };
  const can = (dir: -1 | 1) => free && !locked(menuRow) && plain(s.visibleRows[here + dir] as GridRow<unknown> | undefined) && !locked(s.visibleRows[here + dir]);
  return [
    { key: 'moveRowUp', label: t('moveRowUp'), shortcut: 'Alt+Shift+Up', disabled: !can(-1), onSelect: () => step(-1) },
    { key: 'moveRowDown', label: t('moveRowDown'), shortcut: 'Alt+Shift+Down', disabled: !can(1), onSelect: () => step(1) },
  ];
}
