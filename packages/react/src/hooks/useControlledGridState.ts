'use client';

import { useEffect, useRef } from 'react';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect.js';
import type {
  CellAddress,
  CellRange,
  ColumnFilter,
  ColumnKey,
  GridEngine,
  GridOptions,
  GridState,
  GroupingState,
  PaginationState,
  PinPosition,
  PivotConfig,
  RowId,
  SortModelItem,
} from '@cobalt-grid/core';

/** Column layout state that can be controlled together. */
export interface CobaltColumnState {
  /** Every column key, in display order */
  columnOrder: ColumnKey[];
  /** Pixel width per column key */
  columnWidths: Record<ColumnKey, number>;
  /** Keys of the hidden columns */
  hiddenColumns: ColumnKey[];
  /** Pinned side per column key. `null` or a missing key means not pinned. */
  pinnedColumns: Record<ColumnKey, PinPosition>;
}

/** A cell, by the id of its row and the key of its column. It follows its row through sorting and filtering. */
export interface CobaltCellAddress {
  rowId: RowId;
  colKey: ColumnKey;
}

/** A block of cells from `start` to `end`, both corners included */
export interface CobaltCellRange {
  start: CobaltCellAddress;
  end: CobaltCellAddress;
}

/** The parts of grouping that `onGroupingChange` reports. Expanded groups have their own prop. */
export type CobaltGroupingChange = Pick<GroupingState, 'columns'> & { defaultExpanded: boolean };

/**
 * Props that make grid state controlled. A piece of state is controlled when its value
 * prop and its change callback are both given. With only the value, it is applied on mount
 * and again whenever it changes by value. With only the callback, the grid owns the state
 * and still reports it.
 */
export interface CobaltGridControlledProps {
  /** Controlled with `sortModel` */
  onSortModelChange?: (sortModel: SortModelItem[]) => void;
  /** Controlled with `filters` */
  onFiltersChange?: (filters: ColumnFilter[]) => void;
  /** Controlled with `quickSearch` */
  onQuickSearchChange?: (quickSearch: string) => void;
  /** Controlled with `grouping`. Only `columns` and `defaultExpanded` are controlled. */
  onGroupingChange?: (grouping: CobaltGroupingChange) => void;
  /** Controlled with `pivot` */
  onPivotChange?: (pivot: PivotConfig) => void;
  /** Controlled with `pagination` */
  onPaginationChange?: (pagination: PaginationState) => void;
  /** Column order, widths, pinning and visibility. Fields you leave out are not controlled. */
  columnState?: Partial<CobaltColumnState>;
  onColumnStateChange?: (columnState: CobaltColumnState) => void;
  /** Selected row ids. Controlled with `onSelectedRowIdsChange`. */
  selectedRowIds?: RowId[];
  onSelectedRowIdsChange?: (selectedRowIds: RowId[]) => void;
  /** Expanded state per group key. Controlled with `onExpandedGroupsChange`. */
  expandedGroups?: Record<string, boolean>;
  onExpandedGroupsChange?: (expandedGroups: Record<string, boolean>) => void;
  /** The active cell, or `null` for none. Controlled with `onActiveCellChange`. */
  activeCell?: CobaltCellAddress | null;
  onActiveCellChange?: (activeCell: CobaltCellAddress | null) => void;
  /** The selected blocks of cells. Controlled with `onCellSelectionChange`. */
  cellSelection?: CobaltCellRange[];
  onCellSelectionChange?: (cellSelection: CobaltCellRange[]) => void;
}

type ControlledProps<T> = CobaltGridControlledProps &
  Pick<GridOptions<T>, 'sortModel' | 'filters' | 'quickSearch' | 'grouping' | 'pivot' | 'pagination'>;

interface Slice<T> {
  /** The value prop, as the caller wrote it */
  prop: unknown;
  onChange: ((value: unknown) => void) | undefined;
  /** Engine references the slice reads from. Unchanged references mean an unchanged slice. */
  deps: (s: GridState<T>) => readonly unknown[];
  read: (s: GridState<T>) => unknown;
  /** Fill the fields a partial prop leaves out from the current value */
  complete: (prop: unknown, current: unknown) => unknown;
  write: (e: GridEngine<T>, target: unknown) => void;
  equal: (a: unknown, b: unknown) => boolean;
  /** Shape handed to the callback */
  out: (value: unknown) => unknown;
  /** Tells whether two values look the same to the callback, so a change it cannot show is not reported */
  reported?: (a: unknown, b: unknown) => boolean;
}

interface SliceSpec<T, V, P> {
  prop: P | undefined;
  onChange: ((value: never) => void) | undefined;
  deps: (s: GridState<T>) => readonly unknown[];
  read: (s: GridState<T>) => V;
  complete?: (prop: P, current: V) => V;
  write: (e: GridEngine<T>, target: V) => void;
  equal?: (a: V, b: V) => boolean;
  out?: (value: V) => unknown;
  reported?: (a: V, b: V) => boolean;
}

function slice<T, V, P = V>(spec: SliceSpec<T, V, P>): Slice<T> {
  return {
    prop: spec.prop,
    onChange: spec.onChange as Slice<T>['onChange'],
    deps: spec.deps,
    read: spec.read,
    complete: (spec.complete ?? ((p: P) => p as unknown as V)) as Slice<T>['complete'],
    write: spec.write as Slice<T>['write'],
    equal: (spec.equal ?? valueEqual) as Slice<T>['equal'],
    out: (spec.out ?? ((v: V) => v)) as Slice<T>['out'],
    reported: spec.reported as Slice<T>['reported'],
  };
}

/** The grouping fields besides `columns` and `defaultExpanded` that the `grouping` prop sets. The callback does not report them. */
const GROUPING_EXTRAS = ['groupOrder', 'groupComparator', 'groupFilter', 'groupFilterFn', 'hideSingleRowGroups', 'allowUnbalancedGroups'] as const;
type GroupingValue = CobaltGroupingChange & Pick<GroupingState, (typeof GROUPING_EXTRAS)[number]>;

/** A function in both is equal whichever it is, since the engine calls the latest one the app passed */
function groupingEqual(a: GroupingValue, b: GroupingValue): boolean {
  const x = a as unknown as Record<string, unknown>;
  const y = b as unknown as Record<string, unknown>;
  return ['columns', 'defaultExpanded', ...GROUPING_EXTRAS].every((k) => (typeof x[k] === 'function' ? typeof y[k] === 'function' : valueEqual(x[k], y[k])));
}

/** Structural equality for the plain data the grid state is made of. */
export function valueEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  const arrA = Array.isArray(a);
  if (arrA !== Array.isArray(b)) return false;
  if (arrA) {
    const x = a as unknown[];
    const y = b as unknown[];
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (!valueEqual(x[i], y[i])) return false;
    return true;
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const ka = Object.keys(ra).filter((k) => ra[k] !== undefined);
  const kb = Object.keys(rb).filter((k) => rb[k] !== undefined);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!valueEqual(ra[k], rb[k])) return false;
  return true;
}

function setEqual<V>(a: ReadonlySet<V>, b: ReadonlySet<V>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

function pinnedEqual(a: Record<ColumnKey, PinPosition>, b: Record<ColumnKey, PinPosition>): boolean {
  if (a === b) return true;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if ((a[k] ?? null) !== (b[k] ?? null)) return false;
  }
  return true;
}

interface InternalColumnState {
  columnOrder: ColumnKey[];
  columnWidths: Record<ColumnKey, number>;
  hiddenColumns: Set<ColumnKey>;
  pinnedColumns: Record<ColumnKey, PinPosition>;
}

function columnStateEqual(a: InternalColumnState, b: InternalColumnState): boolean {
  return (
    valueEqual(a.columnOrder, b.columnOrder) &&
    valueEqual(a.columnWidths, b.columnWidths) &&
    setEqual(a.hiddenColumns, b.hiddenColumns) &&
    pinnedEqual(a.pinnedColumns, b.pinnedColumns)
  );
}

function addressOf(a: CellAddress | null | undefined): CobaltCellAddress | null {
  return a && a.rowId !== undefined && a.colKey !== undefined ? { rowId: a.rowId, colKey: a.colKey } : null;
}

function rangesOf(ranges: CellRange[]): CobaltCellRange[] {
  const out: CobaltCellRange[] = [];
  for (const r of ranges) {
    const start = addressOf(r.start);
    const end = addressOf(r.end);
    if (start && end) out.push({ start, end });
  }
  return out;
}

/** The place of a cell in the rows and columns now shown, or null when its row or column is not shown */
function locate<T>(state: GridState<T>, a: CobaltCellAddress): CellAddress | null {
  const rowIndex = state.visibleRows.findIndex((r) => r?.id === a.rowId);
  const colIndex = state.visibleColumns.findIndex((c) => c.key === a.colKey);
  return rowIndex < 0 || colIndex < 0 ? null : { rowIndex, colIndex, rowId: a.rowId, colKey: a.colKey };
}

function pick(o: object, keys: readonly string[], present = false): Record<string, unknown> {
  const r = o as Record<string, unknown>;
  return Object.fromEntries(keys.filter((k) => !present || k in r).map((k) => [k, r[k]]));
}

function buildSlices<T>(props: ControlledProps<T>, latest: () => ControlledProps<T>): Slice<T>[] {
  return [
    slice<T, SortModelItem[]>({
      prop: props.sortModel,
      onChange: props.onSortModelChange,
      deps: (s) => [s.sortModel],
      read: (s) => s.sortModel,
      write: (e, v) => e.setSortModel(v),
    }),
    slice<T, ColumnFilter[]>({
      prop: props.filters,
      onChange: props.onFiltersChange,
      deps: (s) => [s.filters],
      read: (s) => s.filters,
      write: (e, v) => e.setFilters(v),
    }),
    slice<T, string>({
      prop: props.quickSearch,
      onChange: props.onQuickSearchChange,
      deps: (s) => [s.quickSearch],
      read: (s) => s.quickSearch,
      write: (e, v) => e.setQuickSearch(v),
    }),
    slice<T, GroupingValue, Partial<GroupingState>>({
      prop: props.grouping,
      onChange: props.onGroupingChange,
      deps: (s) => [s.grouping.columns, s.grouping.defaultExpanded, ...GROUPING_EXTRAS.map((k) => s.grouping[k])],
      read: (s) => ({ ...pick(s.grouping, GROUPING_EXTRAS), columns: s.grouping.columns, defaultExpanded: s.grouping.defaultExpanded ?? true }),
      // A field the prop leaves out is not controlled. One set to `undefined` is cleared.
      complete: (p, cur) => ({ ...cur, ...pick(p, GROUPING_EXTRAS, true), columns: p.columns ?? cur.columns, defaultExpanded: p.defaultExpanded ?? cur.defaultExpanded }),
      write: (e, v) => {
        // The engine calls the latest function, so an inline one is not stale
        const live = (k: (typeof GROUPING_EXTRAS)[number]) => (...args: unknown[]) => (latest().grouping?.[k] as ((...a: unknown[]) => unknown) | undefined)?.(...args);
        e.setGrouping({ ...v, ...Object.fromEntries(GROUPING_EXTRAS.filter((k) => typeof v[k] === 'function').map((k) => [k, live(k)])) });
      },
      equal: groupingEqual,
      out: (v) => ({ columns: v.columns, defaultExpanded: v.defaultExpanded }),
      reported: (a, b) => valueEqual(a.columns, b.columns) && a.defaultExpanded === b.defaultExpanded,
    }),
    slice<T, Record<string, boolean>>({
      prop: props.expandedGroups,
      onChange: props.onExpandedGroupsChange,
      deps: (s) => [s.grouping.expandedGroups],
      read: (s) => s.grouping.expandedGroups,
      write: (e, v) => e.setGrouping({ expandedGroups: v }),
    }),
    slice<T, PivotConfig, Partial<PivotConfig>>({
      prop: props.pivot,
      onChange: props.onPivotChange,
      deps: (s) => [s.pivot],
      read: (s) => s.pivot,
      complete: (p, cur) => ({ ...cur, ...p }),
      write: (e, v) => e.setPivot(v),
    }),
    slice<T, PaginationState, Partial<PaginationState>>({
      prop: props.pagination,
      onChange: props.onPaginationChange,
      deps: (s) => [s.pagination],
      read: (s) => s.pagination,
      complete: (p, cur) => ({ ...cur, ...p }),
      write: (e, v) => e.setPagination(v),
    }),
    slice<T, InternalColumnState, Partial<CobaltColumnState>>({
      prop: props.columnState,
      onChange: props.onColumnStateChange,
      deps: (s) => [s.columnOrder, s.columnWidths, s.hiddenColumns, s.pinnedColumns],
      read: (s) => ({
        columnOrder: s.columnOrder,
        columnWidths: s.columnWidths,
        hiddenColumns: s.hiddenColumns,
        pinnedColumns: s.pinnedColumns,
      }),
      complete: (p, cur) => ({
        columnOrder: p.columnOrder ?? cur.columnOrder,
        columnWidths: p.columnWidths ? { ...cur.columnWidths, ...p.columnWidths } : cur.columnWidths,
        hiddenColumns: p.hiddenColumns ? new Set(p.hiddenColumns) : cur.hiddenColumns,
        pinnedColumns: p.pinnedColumns ?? cur.pinnedColumns,
      }),
      write: (e, v) =>
        e.restoreState({
          columnOrder: v.columnOrder,
          columnWidths: v.columnWidths,
          userSizedColumns: Object.keys(v.columnWidths),
          hiddenColumns: Array.from(v.hiddenColumns),
          pinnedColumns: v.pinnedColumns,
        }),
      equal: columnStateEqual,
      out: (v) => ({
        columnOrder: [...v.columnOrder],
        columnWidths: { ...v.columnWidths },
        hiddenColumns: Array.from(v.hiddenColumns),
        pinnedColumns: { ...v.pinnedColumns },
      }),
    }),
    // A cell whose row or column is not shown cannot be selected, so it is cleared
    slice<T, CobaltCellAddress | null>({
      prop: props.activeCell,
      onChange: props.onActiveCellChange,
      deps: (s) => [s.activeCell],
      read: (s) => addressOf(s.activeCell),
      write: (e, v) => e.setActiveCell(v ? locate(e.getState(), v) : null),
    }),
    slice<T, CobaltCellRange[]>({
      prop: props.cellSelection,
      onChange: props.onCellSelectionChange,
      deps: (s) => [s.selectionRanges],
      read: (s) => rangesOf(s.selectionRanges),
      write: (e, v) => {
        const s = e.getState();
        const ranges: CellRange[] = [];
        for (const r of v) {
          const start = locate(s, r.start);
          const end = locate(s, r.end);
          if (start && end) ranges.push({ start, end });
        }
        e.setSelectionRanges(ranges);
      },
    }),
    slice<T, Set<RowId>, RowId[]>({
      prop: props.selectedRowIds,
      onChange: props.onSelectedRowIdsChange,
      deps: (s) => [s.selectedRowIds],
      read: (s) => s.selectedRowIds,
      complete: (p) => new Set(p),
      write: (e, v) => e.setSelectedRowIds(v),
      equal: setEqual,
      out: (v) => Array.from(v),
    }),
  ];
}

interface Track {
  /** Last value seen on the engine, per slice */
  last: unknown[];
  deps: Array<readonly unknown[]>;
  /** The target we last wrote, and what the engine held afterwards (it may clamp) */
  writtenTarget: unknown[];
  writtenResult: unknown[];
  propSeen: unknown[];
  /** The last value prop of a slice with no callback, to tell a real change from a new literal */
  valueSeen: unknown[];
  busy: boolean;
}

const isControlled = <T>(s: Slice<T>): boolean => s.prop !== undefined && s.onChange !== undefined;

function sameDeps(a: readonly unknown[] | undefined, b: readonly unknown[]): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** What the grid held when its controlled state should have started, so the part can report what changed while it loaded */
export interface ControlledBaseline<T> {
  /** A copy of the engine state, taken after the first values were applied */
  state: GridState<T>;
  /** The props of that render */
  props: ControlledProps<T>;
}

/** The controlled state of one grid. `update` runs while drawing, `layout` after every draw before paint and `attach` once. */
export interface Controlled<T> {
  update: (props: ControlledProps<T>) => void;
  layout: () => void;
  /** Starts reporting. Returns the stop. */
  attach: () => () => void;
}

/**
 * Makes grid state controllable. A controlled slice follows its prop and, when the user
 * or the engine API asks for a change, reports it through the callback and puts the
 * engine back to the prop. An uncontrolled slice keeps its own value and still reports.
 * A new but equal prop (compared by value) does nothing to the engine.
 * With `from`, the grid drew and was changed before this started: the first `layout` applies the props that moved since, and `attach`
 * reports the net change of each slice since `from`.
 */
export function createControlled<T>(engine: GridEngine<T>, from?: ControlledBaseline<T>): Controlled<T> {
  let props = (from?.props ?? {}) as ControlledProps<T>; // replaced by `update` before first use
  const latest = () => props;
  let slices = buildSlices(props, latest);
  let track: Track | null = null;
  let pending: Array<{ i: number; value: unknown }> = [];
  // The first `layout` of a grid that started late puts every controlled slice back, whether or not its prop moved: the grid may not hold it
  let late = false;

  const getTrack = (): Track => {
    if (!track) {
      const state = from?.state ?? engine.getState();
      track = {
        last: slices.map((s) => s.read(state)),
        deps: slices.map((s) => s.deps(state)),
        writtenTarget: [],
        writtenResult: [],
        propSeen: [],
        valueSeen: [],
        busy: false,
      };
      if (from) {
        late = true;
        // The props of the first draw were applied then
        buildSlices(from.props, latest).forEach((s, i) => {
          if (isControlled(s)) track!.propSeen[i] = s.prop;
          else track!.valueSeen[i] = s.prop;
        });
        // What the grid holds now against what it held then
        const now = engine.getState();
        slices.forEach((s, i) => {
          const d = s.deps(now);
          if (sameDeps(track!.deps[i], d)) return;
          const value = s.read(now);
          if (!s.equal(value, track!.last[i]) && !s.reported?.(value, track!.last[i])) pending.push({ i, value });
        });
      }
    }
    return track;
  };

  /** Write every controlled slice that has drifted from its prop. Returns whether anything was written. */
  const reconcile = (track: Track): void => {
    const current = slices;
    for (let pass = 0; pass < 2; pass++) {
      const written: number[] = [];
      engine.batch(() => {
        current.forEach((s, i) => {
          if (!isControlled(s)) return;
          const cur = s.read(engine.getState());
          const target = s.complete(s.prop, cur);
          if (s.equal(cur, target)) return;
          // The engine can clamp a value (a page past the end). Leave that result alone.
          const wt = track.writtenTarget[i];
          if (wt !== undefined && s.equal(wt, target) && s.equal(cur, track.writtenResult[i])) return;
          s.write(engine, target);
          track.writtenTarget[i] = target;
          written.push(i);
        });
      });
      if (written.length === 0) return;
      for (const i of written) track.writtenResult[i] = current[i].read(engine.getState());
    }
  };

  const refresh = (track: Track): void => {
    const state = engine.getState();
    slices.forEach((s, i) => {
      const d = s.deps(state);
      if (sameDeps(track.deps[i], d)) return;
      track.deps[i] = d;
      track.last[i] = s.read(state);
    });
  };

  return {
    update(next) {
      props = next;
      slices = buildSlices(props, latest);
    },
    // Apply prop changes before paint
    layout() {
      const track = getTrack();
      const current = slices;
      let changed = late;
      late = false;
      const apply: Array<{ s: Slice<T>; target: unknown }> = [];
      current.forEach((s, i) => {
        if (isControlled(s)) {
          if (track.propSeen[i] === s.prop) return;
          track.propSeen[i] = s.prop;
          changed = true;
          return;
        }
        // A value with no callback: applied on mount, and again when it changes by value
        const prev = track.valueSeen[i];
        track.valueSeen[i] = s.prop;
        if (s.prop === undefined || prev === s.prop) return;
        const cur = s.read(engine.getState());
        const target = s.complete(s.prop, cur);
        const before = prev === undefined ? cur : s.complete(prev, cur);
        if (s.equal(target, before)) return;
        apply.push({ s, target });
      });
      if (!changed && apply.length === 0) return;
      track.busy = true;
      try {
        if (apply.length > 0) {
          engine.batch(() => {
            for (const a of apply) a.s.write(engine, a.target);
          });
        }
        reconcile(track);
        refresh(track);
      } finally {
        track.busy = false;
      }
      // Runs after every render by design. It returns early unless a prop changed.
    },
    // Report engine changes, and undo them for controlled slices
    attach() {
      const off = engine.subscribe((state) => {
        const track = getTrack();
        if (track.busy) return;
        const current = slices;
        const changes: Array<{ s: Slice<T>; value: unknown }> = [];
        let drifted = false;
        current.forEach((s, i) => {
          const d = s.deps(state);
          if (sameDeps(track.deps[i], d)) return;
          track.deps[i] = d;
          if (isControlled(s)) drifted = true;
          const value = s.read(state);
          const before = track.last[i];
          const moved = !s.equal(value, before) && !s.reported?.(value, before);
          track.last[i] = value;
          if (moved && s.onChange) changes.push({ s, value });
        });
        if (changes.length === 0 && !drifted) return;
        track.busy = true;
        try {
          reconcile(track);
          refresh(track);
        } finally {
          track.busy = false;
        }
        for (const { s, value } of changes) s.onChange?.(s.out(value));
      });
      // The changes made before this started are told once, after the grid has been put back
      const late = pending;
      pending = [];
      for (const { i, value } of late) slices[i]?.onChange?.(slices[i].out(value));
      return off;
    },
  };
}

/**
 * Makes grid state controllable. The grid itself loads this code as a part, so a grid that controls nothing never downloads it.
 * Call it for your own engine.
 */
export function useControlledGridState<T>(engine: GridEngine<T>, props: ControlledProps<T>): void {
  const ref = useRef<{ engine: GridEngine<T>; controlled: Controlled<T> } | null>(null);
  if (ref.current?.engine !== engine) ref.current = { engine, controlled: createControlled(engine) };
  const { controlled } = ref.current;
  controlled.update(props);
  useIsomorphicLayoutEffect(() => controlled.layout());
  useEffect(() => controlled.attach(), [controlled]);
}
