import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  type GridState,
  type GridVirtualizer,
  getCellValue,
  isCellEditable,
  type ColumnDef,
  type GridEngine,
  type GridRow,
  type SortModelItem,
} from '@cobalt-grid/core';
import { setFieldValue } from '@cobalt-grid/core/internal';
import { pinnedCellStyle, utilityCellStyle, type ColumnLayout } from './layout.js';
import type { Translate } from './locale.js';
import type { CobaltGridRowExtrasProps } from './rowExtrasProps.js';

// The pieces around the rows: the load more row, the draft row, the index bar and the add column button.
// They are a part, so a grid that uses none of them never loads them.

export interface LoadMoreProps {
  rowCount: number;
  /** The last row index drawn, for the scroll trigger */
  endIndex: number;
  threshold: number;
  hasMore: boolean;
  button: boolean;
  onLoadMore: () => void | Promise<unknown>;
  t: Translate;
}

/** Calls `onLoadMore` near the end of the rows, or shows the button that does. */
export function LoadMore({ rowCount, endIndex, threshold, hasMore, button, onLoadMore, t }: LoadMoreProps) {
  const [busy, setBusy] = useState(false);
  const calledFor = useRef(-1);
  const live = useRef(onLoadMore);
  live.current = onLoadMore;
  const run = () => {
    let out: void | Promise<unknown>;
    try {
      out = live.current();
    } catch {
      return;
    }
    if (out && typeof (out as Promise<unknown>).then === 'function') {
      setBusy(true);
      const done = () => setBusy(false);
      (out as Promise<unknown>).then(done, done);
    }
  };
  const near = endIndex >= rowCount - 1 - threshold;
  useEffect(() => {
    if (button || !hasMore || busy || !near || calledFor.current === rowCount) return;
    calledFor.current = rowCount;
    run();
  }, [button, hasMore, busy, near, rowCount]);
  if (!button || !hasMore) return null;
  return (
    <div className="cg-load-more">
      <button type="button" className="cg-btn" disabled={busy} aria-busy={busy || undefined} onClick={run}>
        {busy ? t('loadingMore') : t('loadMore')}
      </button>
    </div>
  );
}

/**
 * Functions the first load already holds, handed over so this part does not import the files they
 * live in. A file used by the first load and a part is split into a chunk of its own, which costs more.
 */
export interface RowTools<T> {
  coerce: (raw: string, column: ColumnDef<T>) => unknown;
  validate: (value: unknown, row: GridRow<T>, column: ColumnDef<T>) => { valid: boolean; message?: string; severity?: string };
  unreadable: (value: unknown, column: ColumnDef<T>) => boolean;
}

export interface DraftRowProps<T> {
  tools: RowTools<T>;
  engine: GridEngine<T>;
  layout: ColumnLayout<T>;
  colStart: number;
  colEnd: number;
  height: number;
  position: 'top' | 'bottom';
  /** `'onLeave'` adds the row when focus leaves it with something typed, without Enter */
  commitOn?: 'enter' | 'onLeave';
  defaults?: Partial<T>;
  onCommit?: (record: T) => T | false | void;
  t: Translate;
}

/** The draft row. Its inputs are plain text, read like pasted text when the row is added. */
export function DraftRow<T>({ tools, engine, layout, colStart, colEnd, height, position, commitOn, defaults, onCommit, t }: DraftRowProps<T>) {
  const [text, setText] = useState<Record<string, string>>({});
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const columns = layout.columns as unknown as ColumnDef<T>[];
  const probe = { id: '', data: (defaults ?? {}) as T } as GridRow<T>;
  const editable = (col: ColumnDef<T>) => isCellEditable(col, probe);

  const clear = () => {
    setText({});
    setError(null);
  };

  const commit = (leaving = false) => {
    let data = { ...(defaults ?? {}) } as T;
    let filled = false;
    const values: Array<[ColumnDef<T>, unknown]> = [];
    for (const col of columns) {
      const raw = text[col.key];
      if (raw === undefined || raw.trim() === '') continue;
      const value = tools.coerce(raw, col);
      values.push([col, value]);
      data = setFieldValue(data, col.field ?? col.key, value);
      filled = true;
    }
    if (!filled) return;
    const row = { id: '', data } as GridRow<T>;
    for (const [col, value] of values) {
      const res = tools.validate(value, row, col);
      const message = tools.unreadable(value, col) ? `${col.title}: ${t('draftRowUnreadable')}` : !res.valid && res.severity !== 'warning' ? res.message || col.title : null;
      if (message) {
        setError({ key: col.key, message });
        // Focus is on its way elsewhere when the user is leaving, and is not pulled back
        if (!leaving) Array.from(root.current?.querySelectorAll<HTMLInputElement>('input') ?? []).find((el) => el.dataset.col === col.key)?.focus();
        return;
      }
    }
    let record: T = data;
    if (onCommit) {
      const out = onCommit(data);
      if (out === false) return;
      if (out !== undefined && out !== null) record = out as T;
    }
    try {
      engine.addRow(record, position === 'top' ? 0 : undefined, 'ui');
    } catch (e) {
      setError({ key: '', message: e instanceof Error ? e.message : String(e) });
      return;
    }
    clear();
    if (!leaving) root.current?.querySelector<HTMLInputElement>('input')?.focus();
  };

  const firstEditable = columns.findIndex(editable);
  const cell = (ci: number, zone: 'left' | 'center' | 'right'): React.ReactNode => {
    const col = columns[ci];
    const style: React.CSSProperties = { width: layout.widths[ci] };
    const cls = 'cg-cell cg-draft-cell' + pinnedCellStyle(zone, layout, ci, style);
    const bad = error?.key === col.key;
    return (
      <div key={col.key} role="gridcell" aria-colindex={ci + 1} className={cls} style={style}>
        {editable(col) && (
          <input
            className="cg-draft-input"
            data-col={col.key}
            value={text[col.key] ?? ''}
            placeholder={ci === firstEditable ? t('draftRowPlaceholder') : undefined}
            aria-label={`${col.title}, ${t('draftRowPlaceholder')}`}
            aria-invalid={bad || undefined}
            title={bad ? error!.message : undefined}
            onChange={(e) => {
              setText({ ...text, [col.key]: e.target.value });
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                clear();
              }
            }}
          />
        )}
        {ci === firstEditable && (
          <button type="button" className="cg-draft-add" aria-label={t('draftRowAdd')} title={t('draftRowAdd')} onClick={() => commit()}>
            +
          </button>
        )}
      </div>
    );
  };

  const left: React.ReactNode[] = [];
  for (let ci = 0; ci < layout.leftCount; ci++) left.push(cell(ci, 'left'));
  const center: React.ReactNode[] = [];
  for (let ci = colStart; ci < colEnd; ci++) center.push(cell(ci, 'center'));
  const right: React.ReactNode[] = [];
  for (let ci = layout.centerEnd; ci < layout.columns.length; ci++) right.push(cell(ci, 'right'));

  return (
    <div
      ref={root}
      className={`cg-row cg-row-pinned cg-row-draft cg-row-draft-${position}`}
      role="row"
      aria-label={t('draftRowPlaceholder')}
      style={{ height, width: layout.totalWidth }}
      onBlur={
        commitOn === 'onLeave'
          ? (e) => {
              // Moving between the boxes of the row, or to its add button, is not leaving it
              if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) commit(true);
            }
          : undefined
      }
    >
      {layout.hasRowDrag && !layout.dragRight && <div role="gridcell" className="cg-cell cg-cell-util cg-pinned-left" style={utilityCellStyle('drag', layout)} />}
      {layout.hasRowSelect && !layout.selectRight && <div role="gridcell" className="cg-cell cg-cell-util cg-pinned-left" style={utilityCellStyle('select', layout)} />}
      {layout.rowNumberWidth > 0 && <div role="rowheader" className="cg-cell cg-cell-util cg-cell-rownum cg-pinned-left" style={utilityCellStyle('number', layout)} />}
      {left}
      <div className="cg-center" style={{ width: layout.centerWidth }}>
        {center}
      </div>
      {right}
      {layout.selectRight && <div role="gridcell" className={`cg-cell cg-cell-util${layout.selectRight ? ' cg-pinned-right' : ' cg-pinned-left'}`} style={utilityCellStyle('select', layout)} />}
      {layout.dragRight && <div role="gridcell" className={`cg-cell cg-cell-util${layout.dragRight ? ' cg-pinned-right' : ' cg-pinned-left'}`} style={utilityCellStyle('drag', layout)} />}
      {error && (
        <div className="cg-draft-error" role="alert">
          {error.message}
        </div>
      )}
    </div>
  );
}

/** The letter a value is filed under in the index bar: A to Z, or # for anything else. */
export function indexLetter(value: unknown): string {
  const first = String(value ?? '').trim().charAt(0).toUpperCase();
  return first >= 'A' && first <= 'Z' ? first : '#';
}

/**
 * The row to scroll to for a letter: the first row filed under it, or under the next letter that has
 * rows when it has none. Null when no row is at or after it.
 */
export function indexTarget(firstRows: ReadonlyMap<string, number>, letter: string): number | null {
  if (firstRows.has(letter)) return firstRows.get(letter)!;
  let best: number | null = null;
  for (const [l, at] of firstRows) if (l > letter && l !== '#' && (best === null || at < best)) best = at;
  return best;
}

const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

export interface IndexBarProps<T> {
  rows: GridRow<T>[];
  columns: ColumnDef<T>[];
  sortModel: SortModelItem[];
  /** `true` for the sorted column or the first one, or a column key */
  column: boolean | string;
  scrollToRow: (rowIndex: number) => void;
  /** Pixels the bar keeps clear above and below, for the header and the pinned rows */
  top: number;
  bottom: number;
  t: Translate;
}

/** The A to Z bar. Pressing or dragging over a letter scrolls to its first row. */
export function IndexBar<T>({ rows, columns, sortModel, column, scrollToRow, top, bottom, t }: IndexBarProps<T>) {
  const key = typeof column === 'string' ? column : (sortModel[0]?.colKey ?? columns[0]?.key);
  const col = columns.find((c) => c.key === key);
  const firstRows = useMemo(() => {
    const map = new Map<string, number>();
    if (!col) return map;
    rows.forEach((row, i) => {
      if (row.kind === 'group' || row.kind === 'detail' || row.total) return;
      const letter = indexLetter(getCellValue(row, col));
      if (!map.has(letter)) map.set(letter, i);
    });
    return map;
  }, [rows, col]);
  const [active, setActive] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  if (!col) return null;
  const go = (letter: string) => {
    const at = indexTarget(firstRows, letter);
    setActive(letter);
    if (at !== null) scrollToRow(at);
  };
  const fromPointer = (e: React.PointerEvent) => {
    const rect = bar.current?.getBoundingClientRect();
    if (!rect || rect.height === 0) return;
    const i = Math.min(LETTERS.length - 1, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * LETTERS.length)));
    go(LETTERS[i]);
  };
  return (
    <div
      ref={bar}
      className="cg-index-bar"
      role="toolbar"
      aria-orientation="vertical"
      aria-label={t('indexBar')}
      style={{ insetBlockStart: top, insetBlockEnd: bottom }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        fromPointer(e);
      }}
      onPointerMove={(e) => {
        if (e.buttons === 1) fromPointer(e);
      }}
      onPointerUp={() => setActive(null)}
      onPointerCancel={() => setActive(null)}
    >
      {LETTERS.map((letter) => (
        <button
          key={letter}
          type="button"
          tabIndex={-1}
          className={`cg-index-letter${active === letter ? ' cg-index-letter-active' : ''}`}
          data-letter={letter}
          disabled={!firstRows.has(letter) && indexTarget(firstRows, letter) === null}
          aria-label={letter === '#' ? t('indexBarOther') : letter}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              go(letter);
            }
          }}
        >
          {letter}
        </button>
      ))}
    </div>
  );
}

/** The add column button at the end of the header. */
export function AddColumn({ onAdd, t }: { onAdd: () => void; t: Translate }) {
  return (
    <button type="button" className="cg-add-column" aria-label={t('addColumn')} title={t('addColumn')} onClick={onAdd}>
      +
    </button>
  );
}

/** What the pieces read from the grid on each draw. */
export interface ExtrasContext<T> {
  props: CobaltGridRowExtrasProps<T>;
  engine: GridEngine<T>;
  state: GridState<T>;
  layout: ColumnLayout<T>;
  colStart: number;
  colEnd: number;
  rowRange: { endIndex: number };
  rowHeight: number;
  /** The heights of the header and bottom blocks */
  chrome: { header: number; bottom: number };
  hideHeader: boolean;
  /** The rows drawn in the body, frozen ones first, and how many are frozen */
  rows: React.ReactNode[];
  frozenCount: number;
  tools: RowTools<T>;
  api: { scrollToRow: (rowIndex: number, align?: 'start' | 'nearest') => void };
  t: Translate;
}

/** Where the draft row goes, or undefined when it is off, the grid is read-only or a server cannot add. */
export function draftAt<T>(c: ExtrasContext<T>): 'top' | 'bottom' | undefined {
  const { props, state, engine } = c;
  const draft = props.draftRow;
  return draft && !state.readOnly && !(state.serverSide.enabled && !engine.serverEditing().add) ? (typeof draft === 'string' ? draft : draft.position) : undefined;
}

const ADD_COLUMN_WIDTH = 40;

/** The width of the header and body: the columns, the add column button or the end panel, and the space past them. */
export function contentWidth<T>(props: CobaltGridRowExtrasProps<T>, totalWidth: number): number {
  const panel = props.endPanel ? (props.endPanelWidth ?? 240) : 0;
  return totalWidth + Math.max(props.onAddColumn ? ADD_COLUMN_WIDTH : 0, panel) + (props.overscrollX ?? 0);
}

/**
 * The first rows to keep in view: how many, how tall they are together and the rows to draw, with the
 * frozen ones first. A frozen row is drawn in its own block, so its offset is not shifted by `rebase`.
 */
export function frozenRows(
  want: number | undefined,
  rowCount: number,
  virtualizer: GridVirtualizer<unknown>,
  range: { items: Array<{ index: number; offset: number; size: number }> },
  rebase: number
): { count: number; height: number; items: Array<{ index: number; offset: number; size: number }> } {
  const count = Math.max(0, Math.min(Math.floor(want ?? 0), rowCount));
  if (count === 0) return { count, height: 0, items: range.items };
  const items = Array.from({ length: count }, (_, index) => ({ index, offset: virtualizer.getRowOffset(index) + rebase, size: virtualizer.getRowHeight(index) }));
  return { count, height: items[count - 1].offset - rebase + items[count - 1].size, items: [...items, ...range.items.filter((item) => item.index >= count)] };
}

interface GroupIndex {
  /** The nearest open group above each row, or -1 */
  parent: Int32Array;
  /** The index of the totals row of a group, by the index of the group row */
  totalOf: Map<number, number>;
}
const groupIndexes = new WeakMap<object, GroupIndex>();

/** Which group each row belongs to, and where each group's totals row is. Worked out once for each set of rows. */
function groupIndex<T>(rows: GridRow<T>[]): GroupIndex {
  const known = groupIndexes.get(rows);
  if (known) return known;
  const parent = new Int32Array(rows.length).fill(-1);
  const totalOf = new Map<number, number>();
  const stack: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.kind === 'detail') {
      parent[i] = i > 0 ? parent[i - 1] : -1;
      continue;
    }
    const depth = row.depth ?? 0;
    while (stack.length > 0 && (rows[stack[stack.length - 1]].depth ?? 0) >= depth) stack.pop();
    parent[i] = stack.length > 0 ? stack[stack.length - 1] : -1;
    if (row.kind === 'group' && !row.total) stack.push(i);
    else if (row.total === 'group' && parent[i] >= 0) totalOf.set(parent[i], i);
  }
  const made = { parent, totalOf };
  groupIndexes.set(rows, made);
  return made;
}

export interface StickyEntry {
  index: number;
  /** From the top of the block, for the top group rows. From the top of the group rows, for the bottom totals. */
  offset: number;
  size: number;
}

/**
 * The group rows to hold under the header, and the totals rows to hold above the foot. The top ones are the
 * groups the first row in view belongs to, outermost first. The bottom ones are the totals of the groups the
 * last row in view belongs to, innermost first. Each stack covers rows, so the rows it hides are found again
 * with the height of the stack taken off the view.
 */
export function stickyGroups<T>(o: {
  rows: GridRow<T>[];
  virtualizer: GridVirtualizer<unknown>;
  top: number;
  bodyHeight: number;
  frozenHeight: number;
  groups: boolean;
  totals: boolean;
}): { top: StickyEntry[]; topHeight: number; bottom: StickyEntry[]; bottomHeight: number } {
  const { rows, virtualizer: v } = o;
  const none = { top: [], topHeight: 0, bottom: [], bottomHeight: 0 };
  if (rows.length === 0 || o.bodyHeight <= 0) return none;
  const { parent, totalOf } = groupIndex(rows);
  const stack = (chain: number[]): StickyEntry[] => {
    let offset = 0;
    return chain.map((index) => {
      const size = v.getRowHeight(index);
      const entry = { index, offset, size };
      offset += size;
      return entry;
    });
  };
  const sum = (list: StickyEntry[]) => (list.length > 0 ? list[list.length - 1].offset + list[list.length - 1].size : 0);
  // Each level is found under the levels above it: the row left in view decides what the next one is
  let top: StickyEntry[] = [];
  if (o.groups) {
    for (let k = 0; ; k++) {
      const at = Math.min(rows.length - 1, Math.max(0, v.getRowIndexAtOffset(o.top + o.frozenHeight + sum(top))));
      const chain: number[] = [];
      for (let g = parent[at]; g >= 0; g = parent[g]) chain.unshift(g);
      if (chain.length <= k) break;
      top = stack(chain.slice(0, k + 1));
    }
  }
  let bottom: StickyEntry[] = [];
  if (o.totals && totalOf.size > 0) {
    for (let k = 0; ; k++) {
      const at = Math.min(rows.length - 1, Math.max(0, v.getRowIndexAtOffset(o.top + o.bodyHeight - sum(bottom) - 1)));
      const chain: number[] = [];
      for (let g = rows[at].kind === 'group' && !rows[at].total ? at : parent[at]; g >= 0; g = parent[g]) {
        const end = totalOf.get(g);
        if (end !== undefined && end > at) chain.push(end);
      }
      if (chain.length <= k) break;
      bottom = stack(chain.slice(chain.length - k - 1));
    }
  }
  return { top, topHeight: sum(top), bottom, bottomHeight: sum(bottom) };
}

type StickyView = ReturnType<typeof stickyGroups>;

/** The sticky rows for a grouped grid that asks for them, or null. */
export function stickyOf<T>(
  props: CobaltGridRowExtrasProps<T>,
  state: GridState<T>,
  virtualizer: GridVirtualizer<unknown>,
  top: number,
  bodyHeight: number,
  frozenHeight: number
): StickyView | null {
  return (props.stickyGroupRows || props.stickyGroupTotals) && state.grouping.columns.length > 0
    ? stickyGroups({ rows: state.visibleRows, virtualizer, top, bodyHeight, frozenHeight, groups: !!props.stickyGroupRows, totals: !!props.stickyGroupTotals && state.totals.groupTotals === 'bottom' })
    : null;
}

/**
 * The blocks the sticky rows are drawn in. The group rows go under the header and the frozen rows. The totals
 * go above the foot, and a spacer puts them at the end of the rows, where they hold to the view.
 */
export function stickyBlocks(
  sticky: StickyView | null | undefined,
  draw: (e: StickyEntry, key: string, top: number) => React.ReactNode,
  headerHeight: number,
  footHeight: number,
  canvasHeight: number
): React.ReactNode {
  if (!sticky || (sticky.top.length === 0 && sticky.bottom.length === 0)) return null;
  return (
    <>
      {sticky.top.length > 0 && (
        <div className="cg-sticky-groups" style={{ top: headerHeight }} aria-hidden="true">
          {sticky.top.map((e) => draw(e, `sg${e.index}`, e.offset))}
        </div>
      )}
      {sticky.bottom.length > 0 && (
        <>
          <div style={{ height: canvasHeight }} aria-hidden="true" />
          <div className="cg-sticky-totals" style={{ bottom: footHeight }} aria-hidden="true">
            {sticky.bottom.map((e) => draw(e, `st${e.index}`, e.offset - sticky.bottomHeight))}
          </div>
        </>
      )}
    </>
  );
}

const noCaption = (cap: React.ReactNode) => cap === null || cap === undefined || cap === false || cap === '';

/** The height of a row with a caption line, or the height it had. */
export function captionedHeight<T>(
  row: GridRow<T>,
  props: CobaltGridRowExtrasProps<T>,
  base: ((row: GridRow<T>) => number | undefined) | undefined,
  rowHeight: number
): number | undefined {
  const own = base?.(row);
  if (row.kind === 'group' || row.kind === 'detail' || row.total || noCaption(props.rowCaption?.(row))) return own;
  return (own !== undefined && Number.isFinite(own) && own > 0 ? own : rowHeight) + (props.rowCaptionHeight ?? 20);
}

/** What a row draws for its caption: the class and style for the row, and the line itself. Null for none. */
export function captionOf<T>(props: CobaltGridRowExtrasProps<T>) {
  const height = props.rowCaptionHeight ?? 20;
  const position = props.rowCaptionPosition ?? 'below';
  return (row: GridRow<T>) => {
    const cap = props.rowCaption!(row);
    return noCaption(cap)
      ? null
      : {
          cls: ` cg-row-caption-${position}`,
          style: { '--cg-caption-h': `${height}px` } as React.CSSProperties,
          node: (
            <div className="cg-row-caption" data-position={position}>
              <span className="cg-row-caption-text">{cap}</span>
            </div>
          ),
        };
  };
}

/** The block the frozen rows are drawn in, under the header. */
export const frozenBlock = (rows: React.ReactNode, top: number): React.ReactNode => (
  <div className="cg-frozen-rows" style={{ top }}>
    {rows}
  </div>
);

/** What goes in the header: the top draft row and the add column button. */
export function headerPieces<T>(c: ExtrasContext<T>): React.ReactNode {
  const { props, layout, t } = c;
  return (
    <>
      {draftAt(c) === 'top' && draftPiece(c)}
      {props.onAddColumn && !c.hideHeader && (
        <div className="cg-add-column-slot" style={{ insetInlineStart: layout.totalWidth, width: ADD_COLUMN_WIDTH }}>
          <AddColumn onAdd={props.onAddColumn} t={t} />
        </div>
      )}
    </>
  );
}

/** The panel past the last column. */
export function bodyPieces<T>(c: ExtrasContext<T>): React.ReactNode {
  const { props } = c;
  return props.endPanel ? (
    <div className="cg-end-panel" style={{ insetInlineStart: c.layout.totalWidth, width: props.endPanelWidth ?? 240 }}>
      {props.endPanel}
    </div>
  ) : null;
}

/** What follows the body: space past the last row and the load more row. */
export function afterPieces<T>(c: ExtrasContext<T>): React.ReactNode {
  const { props, state, t } = c;
  return (
    <>
      {props.overscrollY ? <div className="cg-overscroll-y" aria-hidden="true" style={{ height: props.overscrollY }} /> : null}
      {props.onLoadMore && !state.serverSide.enabled && (
        <LoadMore
          rowCount={c.state.visibleRows.length}
          endIndex={c.rowRange.endIndex}
          threshold={props.loadMoreThreshold ?? 10}
          hasMore={props.hasMoreRows !== false}
          button={props.loadMoreButton === true}
          onLoadMore={props.onLoadMore}
          t={t}
        />
      )}
    </>
  );
}

function draftPiece<T>(c: ExtrasContext<T>): React.ReactNode {
  const { props } = c;
  return (
    <DraftRow<T>
      tools={c.tools}
      engine={c.engine}
      layout={c.layout}
      colStart={c.colStart}
      colEnd={c.colEnd}
      height={c.rowHeight}
      position={draftAt(c)!}
      commitOn={typeof props.draftRow === 'object' ? props.draftRow.commit : undefined}
      defaults={props.draftRowDefaults}
      onCommit={props.onDraftRowCommit}
      t={c.t}
    />
  );
}

/** The draft row in the bottom block. */
export function bottomPieces<T>(c: ExtrasContext<T>): React.ReactNode {
  return draftAt(c) === 'bottom' ? draftPiece(c) : null;
}

/** The A to Z bar, beside the rows. */
export function mainPieces<T>(c: ExtrasContext<T>): React.ReactNode {
  const { props, state } = c;
  return props.indexBar ? (
    <IndexBar<T>
      rows={state.visibleRows}
      columns={state.visibleColumns}
      sortModel={state.sortModel}
      column={props.indexBar}
      scrollToRow={(i) => c.api.scrollToRow(i, 'start')}
      top={c.chrome.header + 4}
      bottom={c.chrome.bottom + 4}
      t={c.t}
    />
  ) : null;
}

/** Everything the grid draws around its rows, worked out in one call. */
export function shape<T>(c: ExtrasContext<T>) {
  const draft = draftAt(c);
  return {
    draft,
    width: contentWidth(c.props, c.layout.totalWidth),
    header: headerPieces(c),
    body: bodyPieces(c),
    after: afterPieces(c),
    bottom: bottomPieces(c),
    main: mainPieces(c),
    // Frozen rows are the first ones drawn. They sit in a block of their own, under the header.
    frozen: c.frozenCount > 0 ? frozenBlock(c.rows.slice(0, c.frozenCount), c.chrome.header) : null,
    rest: c.rows.slice(c.frozenCount),
  };
}
