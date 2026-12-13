import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { late } from '@cobalt-grid/dom/late';
import type { BodySlotHost, CellSlot, SlotRow } from '@cobalt-grid/dom/internal';
import { place } from './row-pieces.js';
import type { ExpandIconParams, GroupRowParams, LoadingCellParams, RowOptions } from './row-options.js';

interface Box {
  rev: number;
  box: HTMLElement;
  done: (() => void) | null;
}

type Rec = ReturnType<NonNullable<typeof late.slow>['createCellRec']>;

interface Loading {
  rec: Rec;
  inner: HTMLElement;
  rev: number;
}

/** The element's slot host, whose methods this adds to */
type Slots<T> = BodySlotHost<T> & { releaseAll(): void };

/**
 * Draws the content the app gives for group rows, the caption lines, the expand mark and the cells of rows that are loading. The view makes
 * the shell and the element's slot host fills the cells it draws. This adds to that host the rows and cells it leaves out, and runs the
 * cleanup of what it drew before when a row is recycled.
 */
export function createSlotExtra<T extends Record<string, unknown>>(options: () => RowOptions<T>, toggle: (row: GridRow<T>) => void, titleOf: (key: string | undefined) => string) {
  const rows = new Map<string, Box>();
  const icons = new Map<string, Box>();
  const loading = new Map<string, Map<string, Loading>>();

  function drop(map: Map<string, Box>, id: string): void {
    const b = map.get(id);
    map.delete(id);
    b?.done?.();
    b?.box.remove();
  }

  const group = (row: SlotRow<T>): void => {
    const info = row.row;
    const host = row.rowHost;
    const o = options();
    if (!host || !info || info.kind === 'detail') return void drop(rows, row.id);
    const draw = info.kind === 'caption' ? null : o.renderGroupRow;
    if (info.kind === 'caption' ? !o.rowCaption : !draw) return void drop(rows, row.id);
    const have = rows.get(row.id);
    if (have && have.rev === info.rev) return;
    drop(rows, row.id);
    const box = host.ownerDocument.createElement('div');
    host.appendChild(box);
    const b: Box = { rev: info.rev, box, done: null };
    rows.set(row.id, b);
    const p = info.params as { row: GridRow<T>; rowIndex: number };
    if (info.kind === 'caption') {
      const line = o.rowCaption!(p.row);
      box.className = 'cg-row-caption';
      box.dataset.position = o.rowCaptionPosition ?? 'below';
      const text = host.ownerDocument.createElement('span');
      text.className = 'cg-row-caption-text';
      if (line instanceof Node) text.appendChild(line);
      else if (line) text.textContent = String(line);
      box.appendChild(text);
      return;
    }
    const r = p.row;
    const params: GroupRowParams<T> = {
      row: r,
      rowIndex: p.rowIndex,
      value: r.groupValue,
      field: r.groupField,
      title: r.groupField ? titleOf(r.groupField) : '',
      count: r.groupChildCount ?? 0,
      depth: r.depth ?? 0,
      expanded: r.isExpanded ?? true,
      toggle: () => toggle(r),
      aggregates: r.data as T,
    };
    b.done = place(box, draw!(params, box));
  };

  const icon = (row: SlotRow<T>): void => {
    const host = row.iconHost;
    const o = options();
    if (!host || !row.icon || !o.renderExpandIcon) return void drop(icons, row.id);
    const have = icons.get(row.id);
    if (have && have.rev === row.icon.rev) return;
    drop(icons, row.id);
    const p = row.icon.params as { row: GridRow<T>; rowIndex: number; kind: ExpandIconParams<T>['kind']; expanded: boolean };
    const box = host.ownerDocument.createElement('span');
    box.style.display = 'contents';
    host.replaceChildren(box);
    const b: Box = { rev: row.icon.rev, box, done: null };
    icons.set(row.id, b);
    b.done = place(box, o.renderExpandIcon({ row: p.row, rowIndex: p.rowIndex, kind: p.kind, expanded: p.expanded, loading: p.row.loadingChildren === true, failed: p.row.childrenError === true }, box));
  };

  /** The cells of a row that is loading, which the host leaves to the app's `renderLoadingCell` */
  const loadingCells = (row: SlotRow<T>, keys: ReadonlySet<string>): void => {
    const S = late.slow;
    const draw = options().renderLoadingCell;
    let mine = loading.get(row.id);
    for (const key of keys) {
      const slot = row.cells.get(key) as CellSlot<T> | undefined;
      const have = mine?.get(key);
      if (slot?.kind !== 'loadingCell' || !draw || !S) {
        if (have) {
          have.rec.el.remove();
          mine!.delete(key);
        }
        continue;
      }
      if (!mine) loading.set(row.id, (mine = new Map()));
      const p = slot.params;
      let m = have;
      if (!m) {
        const rec = S.createCellRec(row.host.ownerDocument);
        const inner = row.host.ownerDocument.createElement('span');
        inner.style.display = 'contents';
        mine.set(key, (m = { rec, inner, rev: -1 }));
      }
      S.patchCell(m.rec, { ...slot.model, content: { kind: 'dom', render: () => m!.inner } });
      if (m.rev !== slot.paramsRev) {
        m.rev = slot.paramsRev;
        m.inner.replaceChildren();
        const params: LoadingCellParams<T> = { rowIndex: p.rowIndex, colIndex: p.colIndex, column: p.column as ColumnDef<T> };
        const out = draw(params, m.inner);
        if (typeof out === 'string') m.inner.textContent = out;
        else if (out && typeof out !== 'function') m.inner.appendChild(out);
      }
      // The view keeps the cell's host among the row's cells in column order
      if (m.rec.el.parentNode !== slot.host) {
        const after = Array.from(slot.host.children).find((c) => Number((c as HTMLElement).dataset.ci) > p.colIndex);
        slot.host.insertBefore(m.rec.el, after ?? null);
      }
    }
  };

  const dropLoading = (id: string): void => {
    for (const m of loading.get(id)?.values() ?? []) m.rec.el.remove();
    loading.delete(id);
  };

  const wants = (kind: string): boolean => {
    const o = options();
    return kind === 'groupRow' || kind === 'fullWidth' ? Boolean(o.renderGroupRow) : kind === 'caption' ? Boolean(o.rowCaption) : kind === 'expandIcon' ? Boolean(o.renderExpandIcon) : kind === 'loadingCell' && Boolean(o.renderLoadingCell);
  };

  let patched: Slots<T> | null = null;
  return {
    /** Adds the rows and cells this draws to the element's slot host, once for each host */
    install(host: Slots<T>): void {
      if (patched === host) return;
      patched = host;
      const { wantsRow, wantsCell, updateRow, detachRow, releaseAll } = host;
      host.wantsRow = (kind) => wantsRow.call(host, kind) || wants(kind);
      host.wantsCell = (kind, col) => wantsCell.call(host, kind, col) || (kind === 'loadingCell' && Boolean(options().renderLoadingCell));
      host.updateRow = (row, changed) => {
        // The cells of a loading row are this module's, so the host is not told of them
        const rest = new Set<string>();
        for (const key of changed) if (row.cells.get(key)?.kind !== 'loadingCell') rest.add(key);
        updateRow.call(host, row, rest);
        loadingCells(row, changed);
        if (changed.has('*row') || row.row) group(row);
        if (changed.has('*row') || row.icon) icon(row);
      };
      host.detachRow = (row) => {
        drop(rows, row.id);
        drop(icons, row.id);
        dropLoading(row.id);
        detachRow.call(host, row);
      };
      host.releaseAll = () => {
        for (const id of [...rows.keys()]) drop(rows, id);
        for (const id of [...icons.keys()]) drop(icons, id);
        for (const id of [...loading.keys()]) dropLoading(id);
        releaseAll.call(host);
      };
    },
    /** Lets go of what was drawn, for when the view goes */
    releaseAll(): void {
      for (const id of [...rows.keys()]) drop(rows, id);
      for (const id of [...icons.keys()]) drop(icons, id);
      for (const id of [...loading.keys()]) dropLoading(id);
      patched = null;
    },
  };
}

export type SlotExtra<T extends Record<string, unknown>> = ReturnType<typeof createSlotExtra<T>>;
