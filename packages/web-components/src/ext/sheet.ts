import {
  applyCellMerges,
  cellNoteKey,
  compileColourScales,
  compileConditionalFormats,
  mergeBlock,
  noteMap,
  unmergeBlock,
  withCellNote,
  type CellMerge,
  type CellNote,
  type CellSpanInfo,
  type ColourScale,
  type ColumnDef,
  type ConditionalFormat,
  type GridRow,
  type GridState,
} from '@cobalt-grid/core';
import type { ViewOptions } from '@cobalt-grid/dom/internal';
import type { ElementPart } from './host.js';
import { tx } from './strings.js';
import { openPop, type Pop } from './ui.js';

// The sheet tools of the element: conditional formatting rules, colour scales, cell notes and merging cells by hand. Core holds the rules
// and the shared view draws their result (`sheetCells` and `spans`), so this part only keeps the data, offers the menu entries and the note
// editor, and tells the app when a user changed a note or a merge.

type Data = Record<string, unknown>;
type Style = Record<string, string>;
type Format = (row: GridRow<Data>, col: ColumnDef<Data>) => Style | undefined;

const NONE: never[] = [];

/** One function for a cell's style from the rules and the scales. A rule that matches wins over a scale. */
function compileFormats(formats: readonly ConditionalFormat[], scales: readonly ColourScale[], cols: ColumnDef<Data>[], rows: GridRow<Data>[]): Format | null {
  const rule = formats.length > 0 ? compileConditionalFormats(formats, cols) : null;
  const scale = scales.length > 0 ? compileColourScales(scales, cols, rows) : null;
  if (!rule || !scale) return rule ?? scale;
  return (row, col) => {
    const a = rule(row, col);
    const b = scale(row, col);
    return a && b ? { ...b, ...a } : (a ?? b);
  };
}

const part: ElementPart = {
  install(cx) {
    const prop = <V>(name: string): V[] => (cx.prop<V[]>(name) as V[] | undefined) ?? (NONE as V[]);
    const t = (key: Parameters<typeof tx>[1]) => tx(cx, key);
    const notesOn = () => cx.el.hasAttribute('enable-cell-notes');
    const mergesOn = () => cx.el.hasAttribute('enable-merge-cells');
    cx.cells();

    // What the draw reads, rebuilt only when its inputs change, so the view sees the same functions between draws
    let seen: unknown[] = [];
    let format: Format | null = null;
    let notes = noteMap(prop<CellNote>('cellNotes'));
    let sheetCells: ViewOptions<Data>['sheetCells'];
    let spansFor: unknown[] = [];
    let spans: ViewOptions<Data>['spans'];

    const sheetOf = (state: GridState<Data>): ViewOptions<Data>['sheetCells'] => {
      const next = [prop('conditionalFormats'), prop('colourScales'), state.visibleColumns, state.rawRows, prop('cellNotes')];
      if (next.some((v, i) => v !== seen[i])) {
        // A scale reads every row of its columns, so it is built again when the rows change
        if (next[0] !== seen[0] || next[1] !== seen[1] || next[2] !== seen[2] || next[3] !== seen[3]) format = compileFormats(prop<ConditionalFormat>('conditionalFormats'), prop<ColourScale>('colourScales'), state.visibleColumns as ColumnDef<Data>[], state.rawRows as GridRow<Data>[]);
        if (next[4] !== seen[4]) notes = noteMap(prop<CellNote>('cellNotes'));
        seen = next;
        sheetCells = format || notes.size > 0 ? { format: (r, c) => format?.(r as GridRow<Data>, c as ColumnDef<Data>), note: (r, c) => notes.get(cellNoteKey(r.id, c.key)) } : undefined;
      }
      return sheetCells;
    };

    const spansOf = (state: GridState<Data>, base: ViewOptions<Data>['spans']): ViewOptions<Data>['spans'] => {
      const merges = prop<CellMerge>('cellMerges');
      if (merges.length === 0 || state.serverSide.enabled) return base;
      const key = [merges, state.visibleRows, state.visibleColumns, base];
      if (key.some((v, i) => v !== spansFor[i])) {
        spansFor = key;
        const map = applyCellMerges(new Map<string, CellSpanInfo>(), merges, state.visibleRows, state.visibleColumns);
        let max = base?.maxColSpan ?? 1;
        for (const s of map.values()) if (s.colSpan > max) max = s.colSpan;
        spans = { get: (ri, ci) => map.get(`${ri}:${ci}`) ?? base?.get(ri, ci), maxColSpan: max };
      }
      return spans;
    };

    cx.options((o, state) => ({ sheetCells: sheetOf(state as GridState<Data>), spans: spansOf(state as GridState<Data>, o.spans) }));

    // With a controlled prop a change is only proposed. Its undo step goes on the history when the app has applied it, and is dropped if the next value of the prop is not it.
    const waiting: Array<{ name: string; applied(): boolean; label: string; action: { undo(): void; redo(): void } }> = [];
    const undoable = (name: 'cellNotes' | 'cellMerges', controlled: string, applied: () => boolean, label: string, action: { undo(): void; redo(): void }): void => {
      if (cx.el.hasAttribute(controlled)) waiting.push({ name, applied, label, action });
      else cx.undoable(label, action);
    };
    const settle = (name: string): void => {
      for (const w of waiting.filter((x) => x.name === name)) {
        waiting.splice(waiting.indexOf(w), 1);
        if (w.applied()) cx.undoable(w.label, w.action);
      }
    };

    // ---- notes
    let layer: HTMLElement | null = null;
    let editor: Pop | null = null;
    const closeEditor = () => editor?.close();

    const setNote = (rowId: GridRow<Data>['id'], colKey: string, text: string | null) => {
      const list = prop<CellNote>('cellNotes');
      const was = list.find((n) => cellNoteKey(n.rowId, n.colKey) === cellNoteKey(rowId, colKey))?.text ?? null;
      const now = text === null || text.trim() === '' ? null : text;
      if (was === now) return;
      const put = (to: string | null) => {
        const next = withCellNote(prop<CellNote>('cellNotes'), rowId, colKey, to);
        // With `controlled-cell-notes` the change is proposed and the app applies it by setting `cellNotes`
        if (!cx.el.hasAttribute('controlled-cell-notes')) (cx.el as unknown as { cellNotes: CellNote[] }).cellNotes = next;
        cx.emit('cobalt-cell-notes-change', { notes: next, change: { rowId, colKey, text: to } });
      };
      put(now);
      const there = (): string | null => prop<CellNote>('cellNotes').find((n) => cellNoteKey(n.rowId, n.colKey) === cellNoteKey(rowId, colKey))?.text ?? null;
      undoable('cellNotes', 'controlled-cell-notes', () => there() === now, was === null ? 'Add Note' : now === null ? 'Delete Note' : 'Edit Note', { undo: () => put(was), redo: () => put(now) });
    };

    const openNote = (rowIndex: number, colIndex: number): boolean => {
      const s = cx.engine.getState();
      const row = s.visibleRows[rowIndex];
      const col = s.visibleColumns[colIndex];
      if (!row || !col || row.kind === 'group' || row.kind === 'detail') return false;
      closeEditor();
      layer ??= cx.slot('popups');
      const box = document.createElement('div');
      const area = document.createElement('textarea');
      area.setAttribute('aria-label', t('noteLabel'));
      area.value = notes.get(cellNoteKey(row.id, col.key)) ?? '';
      const buttons = document.createElement('div');
      buttons.className = 'cg-row';
      const button = (label: string, run: () => void): void => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.textContent = label;
        b.addEventListener('click', run);
        buttons.append(b);
      };
      const save = () => {
        setNote(row.id, col.key, area.value);
        editor?.close();
      };
      button(t('noteSave'), save);
      if (notes.has(cellNoteKey(row.id, col.key))) button(t('noteDelete'), () => (setNote(row.id, col.key, null), editor?.close()));
      button(t('noteCancel'), () => editor?.close());
      area.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          save();
        }
      });
      box.append(area, buttons);
      const cell = cx.root.querySelector<HTMLElement>(`.cg-row[data-ri="${rowIndex}"] [data-ci="${colIndex}"]`);
      const at = cell ?? cx.root.querySelector('.wrap')!;
      editor = openPop(cx, layer, { at, label: t('noteLabel'), content: box, onClose: () => { editor = null; cx.ctx.focusGrid(); } });
      return true;
    };

    // ---- merges
    const block = () => {
      const r = cx.engine.getState().selectionRanges.at(-1);
      if (!r) return null;
      return { r0: Math.min(r.start.rowIndex, r.end.rowIndex), r1: Math.max(r.start.rowIndex, r.end.rowIndex), c0: Math.min(r.start.colIndex, r.end.colIndex), c1: Math.max(r.start.colIndex, r.end.colIndex) };
    };
    const same = (a: CellMerge, b: CellMerge): boolean => a.rowId === b.rowId && a.colKey === b.colKey && a.rowSpan === b.rowSpan && a.colSpan === b.colSpan;
    const missing = (list: readonly CellMerge[], from: readonly CellMerge[]): CellMerge[] => list.filter((m) => !from.some((o) => same(m, o)));
    /** The merges now, less `out`, with `add` in their place: undo and redo work on what the prop holds now, not on a copy from when the change was made */
    const swap = (out: CellMerge[], add: CellMerge[]): CellMerge[] => [...missing(prop<CellMerge>('cellMerges'), out).filter((m) => !add.some((a) => a.rowId === m.rowId && a.colKey === m.colKey)), ...add];
    const putMerges = (next: CellMerge[], label: string) => {
      const was = prop<CellMerge>('cellMerges');
      const added = missing(next, was);
      const dropped = missing(was, next);
      const set = (to: CellMerge[]) => {
        if (!cx.el.hasAttribute('controlled-cell-merges')) (cx.el as unknown as { cellMerges: CellMerge[] }).cellMerges = to;
        cx.emit('cobalt-merge-change', { merges: to });
      };
      set(next);
      undoable('cellMerges', 'controlled-cell-merges', () => { const now = prop<CellMerge>('cellMerges'); return missing(added, now).length === 0 && missing(dropped, now).length === dropped.length; }, label, { undo: () => set(swap(added, dropped)), redo: () => set(swap(dropped, added)) });
    };

    cx.menu((p, defaults) => {
      const s = cx.engine.getState();
      const out: Array<{ label: string; onSelect(): void }> = [];
      const row = s.visibleRows[p.rowIndex];
      const col = s.visibleColumns[p.colIndex];
      if (notesOn() && row && col && row.kind !== 'group' && row.kind !== 'detail') {
        const has = notes.has(cellNoteKey(row.id, col.key));
        out.push({ label: t(has ? 'noteEdit' : 'noteAdd'), onSelect: () => void openNote(p.rowIndex, p.colIndex) });
        if (has) out.push({ label: t('noteDelete'), onSelect: () => setNote(row.id, col.key, null) });
      }
      const b = mergesOn() && !s.serverSide.enabled ? block() : null;
      const merges = prop<CellMerge>('cellMerges');
      if (b && (b.r0 !== b.r1 || b.c0 !== b.c1) && mergeBlock(merges, s.visibleRows, s.visibleColumns, b)) {
        out.push({ label: t('mergeCells'), onSelect: () => { const next = mergeBlock(prop<CellMerge>('cellMerges'), s.visibleRows, s.visibleColumns, b); if (next) putMerges(next, 'Merge Cells'); } });
      }
      if (b) {
        const un = unmergeBlock(merges, s.visibleRows, s.visibleColumns, b);
        if (un !== merges) out.push({ label: t('unmergeCells'), onSelect: () => putMerges([...un], 'Unmerge Cells') });
      }
      return out.length > 0 ? [...defaults, { kind: 'separator' }, ...out.map((e) => ({ kind: 'item' as const, ...e }))] : defaults;
    });

    cx.key((e) => {
      if (!notesOn() || e.key !== 'F2' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
      const at = cx.engine.getState().activeCell;
      return at ? openNote(at.rowIndex, at.colIndex) : false;
    });

    return {
      update(name) {
        settle(name);
        // A note or a rule set from outside shows at the next draw
        cx.redraw();
      },
      dispose: closeEditor,
    };
  },
};

export default part;
