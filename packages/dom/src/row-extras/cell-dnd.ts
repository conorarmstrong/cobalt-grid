/* eslint-disable @typescript-eslint/no-explicit-any -- the grid's row type is not known here */
import type { CellRange, GridEngine, GridState } from '@cobalt-grid/core';

/** The marker row drags put on their data, so a drop of cells knows to leave them alone. */
export const ROW_DRAG_MIME = 'application/x-cobalt-rows';

/** What the drag and drop of cells needs from the grid. It is read when an event runs, so it may change between draws. */
export interface CellDndHost {
  engine: GridEngine<any>;
  /** The state of the last draw */
  state: GridState<any>;
  latest: () => GridState<any>;
  props: { enableCellDragOut?: boolean; enableCellDrop?: boolean; fileImport?: unknown; animateRows?: boolean; animateColumns?: boolean; animationDuration?: number };
  clipboardText: (range: CellRange, kind: 'copy') => string | null;
  pasteText: (text: string, mode: undefined, at: { rowIndex: number; colIndex: number }) => unknown;
}

/** The largest file a drop reads as text */
const MAX_DROP_BYTES = 5_000_000;
const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const escapeHtml = (text: string) => text.replace(/[&<>]/g, (c) => HTML_ESCAPES[c]);

/** A table for text of tab-separated lines, so a page that takes HTML gets a table. */
export function tsvToHtml(tsv: string): string {
  const lines = tsv.replace(/\r?\n$/, '').split(/\r?\n/);
  return `<table>${lines.map((line) => `<tr>${line.split('\t').map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</table>`;
}

/** The text of the first table in HTML, as tab-separated lines. Null when there is none. */
export function htmlToTsv(html: string): string | null {
  if (typeof DOMParser === 'undefined') return null;
  const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
  if (!table) return null;
  const clean = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
  return Array.from(table.querySelectorAll('tr'))
    .map((tr) => Array.from(tr.querySelectorAll('th, td')).map((cell) => clean(cell.textContent)).join('\t'))
    .join('\n');
}

/** What a drop carries as text: its plain text, else the table in its HTML, else the text of its first file. Null when none of them reads. */
export async function dropText(plain: string, html: string, file: File | undefined): Promise<string | null> {
  if (plain) return plain;
  const table = html ? htmlToTsv(html) : null;
  if (table) return table;
  if (file && file.size <= MAX_DROP_BYTES && (file.type.startsWith('text/') || /\.(csv|tsv|txt)$/i.test(file.name))) return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => resolve(null);
      reader.readAsText(file);
    });
  return null;
}

/**
 * Drag and drop of cells on the grid. With `enableCellDragOut`, a press on a cell of a selected range of two
 * or more cells, or on any selected cell with Alt held, starts a native drag of the range, as text, tab-separated
 * values and a table. With `enableCellDrop`, text, a table or a text file dropped on a cell is pasted from that
 * cell. Returns the function that takes the listeners off.
 */
export function attachCellDnd(root: HTMLElement, host: { current: CellDndHost }): () => void {
  const cleanups: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, capture = false) => {
    root.addEventListener(type, fn as EventListener, capture);
    cleanups.push(() => root.removeEventListener(type, fn as EventListener, capture));
  };
  let held: { cell: HTMLElement; text: string; started: boolean } | null = null;
  const release = () => {
    if (held) held.cell.removeAttribute('draggable');
    held = null;
    window.removeEventListener('mouseup', mouseUp);
  };
  const mouseUp = () => {
    const was = held;
    release();
    // The press was swallowed so the drag could start, so a click that did not drag selects its cell now
    if (was && !was.started) {
      const el = was.cell;
      const ri = Number(el.closest<HTMLElement>('[data-ri]')?.dataset.ri);
      const ci = Number(el.dataset.ci);
      const s = host.current.latest();
      host.current.engine.setActiveCell({ rowIndex: ri, colIndex: ci, rowId: s.visibleRows[ri]?.id, colKey: s.visibleColumns[ci]?.key });
    }
  };

  on(
    'mousedown',
    (e) => {
      const { props, latest, clipboardText } = host.current;
      const target = e.target;
      if (!props.enableCellDragOut || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || !(target instanceof Element) || !target.closest('.cg-body')) return;
      const cell = target.closest<HTMLElement>('[data-ci]');
      const rowEl = target.closest<HTMLElement>('[data-ri]');
      const s = latest();
      if (!cell || !rowEl || s.editingCell || target.closest('[data-fill],input,textarea,select,button')) return;
      const ri = Number(rowEl.dataset.ri);
      const ci = Number(cell.dataset.ci);
      const range = s.selectionRanges.find((r) => {
        const [r0, r1] = [Math.min(r.start.rowIndex, r.end.rowIndex), Math.max(r.start.rowIndex, r.end.rowIndex)];
        const [c0, c1] = [Math.min(r.start.colIndex, r.end.colIndex), Math.max(r.start.colIndex, r.end.colIndex)];
        return ri >= r0 && ri <= r1 && ci >= c0 && ci <= c1 && (e.altKey || r1 > r0 || c1 > c0);
      });
      const text = range ? clipboardText(range, 'copy') : null;
      if (!range || text === null) return;
      // Stops the grid starting a new selection from this press
      e.stopPropagation();
      release();
      cell.draggable = true;
      held = { cell, text, started: false };
      window.addEventListener('mouseup', mouseUp);
    },
    true
  );
  on('dragstart', (e) => {
    if (!held || !e.dataTransfer) return;
    held.started = true;
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('text/plain', held.text);
    e.dataTransfer.setData('text/tab-separated-values', held.text);
    e.dataTransfer.setData('text/html', tsvToHtml(held.text));
  });
  on('dragend', release);

  let over: HTMLElement | null = null;
  const mark = (cell: HTMLElement | null) => {
    if (over === cell) return;
    over?.classList.remove('cg-drop-cell');
    over = cell;
    over?.classList.add('cg-drop-cell');
  };
  const accepts = (e: DragEvent) => {
    const { props } = host.current;
    const types = Array.from(e.dataTransfer?.types ?? []);
    if (!props.enableCellDrop || types.includes(ROW_DRAG_MIME) || !(e.target instanceof Element) || !e.target.closest('.cg-body')) return null;
    if (!types.some((t) => t === 'text/plain' || t === 'text/html' || (t === 'Files' && !props.fileImport))) return null;
    const cell = e.target.closest<HTMLElement>('[data-ci]');
    return cell && cell.closest('[data-ri]') ? cell : null;
  };
  on('dragover', (e) => {
    const cell = accepts(e);
    mark(cell);
    if (!cell || !e.dataTransfer) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  on('dragleave', (e) => {
    if (!(e.relatedTarget instanceof Node) || !root.contains(e.relatedTarget)) mark(null);
  });
  on('drop', (e) => {
    const cell = accepts(e);
    mark(null);
    if (!cell || !e.dataTransfer) return;
    e.preventDefault();
    // The data is only readable while the event runs
    const at = { rowIndex: Number(cell.closest<HTMLElement>('[data-ri]')!.dataset.ri), colIndex: Number(cell.dataset.ci) };
    const dt = e.dataTransfer;
    const read = dropText(dt.getData('text/plain'), dt.getData('text/html'), host.current.props.fileImport ? undefined : dt.files?.[0]);
    void read.then((text) => {
      if (!text) return;
      const s = host.current.latest();
      host.current.engine.setActiveCell({ ...at, rowId: s.visibleRows[at.rowIndex]?.id, colKey: s.visibleColumns[at.colIndex]?.key });
      host.current.pasteText(text, undefined, at);
    });
  });
  return () => {
    release();
    mark(null);
    for (const c of cleanups) c();
  };
}
