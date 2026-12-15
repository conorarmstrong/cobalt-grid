import { GANTT_PALETTE } from '../gantt.js';
import type { ColumnKey, GridRow, RowId } from '../types.js';

// The lanes and cards of a Kanban board. The React view and the element both draw from this.

/** The lane of a card whose lane field is empty. The views show a translated name for it. */
export const UNASSIGNED_LANE = 'Unassigned';

/** The colours of the lanes that are named for a stage, by the lane's name */
export const LANE_COLORS: Record<string, string> = {
  Todo: '#94a3b8',
  Backlog: '#94a3b8',
  'In Progress': '#38bdf8',
  Review: '#f59e0b',
  Blocked: '#ef4444',
  Done: '#22c55e',
};

/** The colours of bars, events and lanes that have no colour of their own, in the order they are given out. They are the Gantt bars' colours. */
export const BAR_PALETTE = GANTT_PALETTE;

/** The colour of a lane: its stage colour, or one from the palette by its place */
export function laneAccent(lane: string, index: number): string {
  return LANE_COLORS[lane] ?? BAR_PALETTE[index % BAR_PALETTE.length].solid;
}

export { viewInitials as initials } from '../gantt.js';

/** The data rows of a list, which is all a board shows */
export function dataRowsOf<T>(rows: GridRow<T>[]): GridRow<T>[] {
  return rows.filter((r) => !r.kind || r.kind === 'data');
}

/** The lane a card is in */
export function laneOf<T>(row: GridRow<T>, laneField: ColumnKey): string {
  return String((row.data as Record<string, unknown>)[laneField] ?? UNASSIGNED_LANE);
}

/** The swimlane of a card. A card whose swimlane field is empty is in the same swimlane as one with no value, which the views name `Unassigned`. */
export function swimlaneOf<T>(row: GridRow<T>, field: ColumnKey): string {
  const v = (row.data as Record<string, unknown>)[field];
  return v === null || v === undefined || v === '' ? UNASSIGNED_LANE : String(v);
}

/** Lanes in `lanes` set the order. Any other lane value in the data is appended so no card is hidden. */
export function kanbanLanes<T>(rows: GridRow<T>[], laneField: ColumnKey, lanes?: string[]): string[] {
  return Array.from(new Set([...(lanes ?? []), ...dataRowsOf(rows).map((r) => laneOf(r, laneField))]));
}

/** The cards of each lane, in the order of `lanes` */
export function kanbanCards<T>(rows: GridRow<T>[], laneField: ColumnKey, lanes: string[]): Array<GridRow<T>[]> {
  const data = dataRowsOf(rows);
  return lanes.map((lane) => data.filter((r) => laneOf(r, laneField) === lane));
}

/** A lane chosen in a form, as the data holds it, which need not be text */
export function heldLane<T>(rows: GridRow<T>[], laneField: ColumnKey, values: Record<string, unknown>): Record<string, unknown> {
  if (typeof values[laneField] !== 'string') return values;
  const held = dataRowsOf(rows).map((r) => (r.data as Record<string, unknown>)[laneField]).find((v) => String(v) === values[laneField]);
  return { ...values, [laneField]: held ?? values[laneField] };
}

/** Where a card was put. The data stays the app's: the app writes the lane, the swimlane and the order. */
export interface KanbanMove {
  /** The place of the card among the cards of its new lane and swimlane, counted without the card itself. 0 is first. */
  index: number;
  /** The card it now stands before, or null when it is last */
  beforeId: RowId | null;
  /** The swimlane it is in, when the board has swimlanes. `'Unassigned'` for the swimlane of cards with no value. */
  swimlane?: string;
  /** With an order field: a number that puts the card between its new neighbours */
  order?: number;
  /**
   * With an order field, when the cards around the place cannot take a number between them (some have no order, or two share one):
   * the order each other card of the cell must be written with, so every card of the cell has one. `order` is the moved card's.
   */
  renumber?: Array<{ id: RowId; order: number }>;
}

/** What `onCollapse` is told: a lane or a swimlane that was folded away or opened */
export interface KanbanCollapse {
  lane?: string;
  swimlane?: string;
  collapsed: boolean;
}

export interface KanbanBoardOptions {
  laneField: ColumnKey;
  lanes?: string[];
  /** A second column whose value is the swimlane of a card, a row of lanes */
  swimlaneField?: ColumnKey;
  /** The swimlanes in order. Others in the data are appended. */
  swimlanes?: string[];
  /** A number column that sets the order of the cards in a lane. Without it the order of the rows is kept. */
  orderField?: ColumnKey;
}

export interface KanbanBoard<T> {
  lanes: string[];
  /** The swimlanes in order, or null when the board has none */
  swimlanes: string[] | null;
  /** The cards of each swimlane and lane: `cells[swimlane][lane]`. A board without swimlanes has one swimlane. */
  cells: Array<Array<GridRow<T>[]>>;
}

/** The numeric value of the order field of a card, or undefined when it has none */
function orderOf<T>(row: GridRow<T> | undefined, field: ColumnKey): number | undefined {
  const v = row ? (row.data as Record<string, unknown>)[field] : undefined;
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/** The lanes, the swimlanes and the cards of each, ordered by the order field when there is one */
export function kanbanBoard<T>(rows: GridRow<T>[], o: KanbanBoardOptions): KanbanBoard<T> {
  const lanes = kanbanLanes(rows, o.laneField, o.lanes);
  const data = dataRowsOf(rows);
  const field = o.swimlaneField;
  const swimlanes = field ? Array.from(new Set([...(o.swimlanes ?? []), ...data.map((r) => swimlaneOf(r, field))])) : null;
  const order = o.orderField;
  const ordered = order ? [...data].sort((a, b) => (orderOf(a, order) ?? Infinity) - (orderOf(b, order) ?? Infinity) || 0) : data;
  const cells = (swimlanes ?? [null]).map((s) => lanes.map((l) => ordered.filter((r) => laneOf(r, o.laneField) === l && (s === null || swimlaneOf(r, field as ColumnKey) === s))));
  return { lanes, swimlanes, cells };
}

/** The work in progress limit of a lane: null when it has none, else whether the lane is over it (more cards) or full (as many) */
export function kanbanWip(count: number, limit: number | undefined): { limit: number; over: boolean; full: boolean } | null {
  if (typeof limit !== 'number' || !(limit >= 0)) return null;
  return { limit, over: count > limit, full: count >= limit };
}

/** The place in a list that a drop at this height means, given the middle height of each card in it (without the dragged card) */
export function kanbanDropIndex(mids: number[], y: number): number {
  // Cards that have no size yet, as in a test, cannot say where the drop is: it goes last
  if (mids.every((m) => m === 0)) return mids.length;
  return mids.filter((m) => m < y).length;
}

/**
 * The place of a card put at `index` among the cards of a cell, as the app is told it. The index is counted without the card.
 * A card with no order sorts after those that have one. When the card goes among cards that have none, or between two with the
 * same number, no number fits, so every card of the cell gets one in `renumber`.
 */
export function kanbanPlace<T>(cell: GridRow<T>[], movedId: RowId, index: number, orderField?: ColumnKey): KanbanMove {
  const rest = cell.filter((r) => r.id !== movedId);
  const at = Math.max(0, Math.min(rest.length, Number.isFinite(index) ? Math.trunc(index) : rest.length));
  const move: KanbanMove = { index: at, beforeId: rest[at]?.id ?? null };
  if (!orderField) return move;
  const orders = rest.map((r) => orderOf(r, orderField));
  // The cards that have a number come first, in order
  const numbered = orders.findIndex((o) => o === undefined);
  const lead = numbered < 0 ? orders.length : numbered;
  const sorted = orders.slice(0, lead).every((o, i) => i === 0 || (orders[i - 1] as number) <= (o as number)) && orders.slice(lead).every((o) => o === undefined);
  const before = at > 0 ? orders[at - 1] : undefined;
  const after = orders[at];
  if (sorted && at <= lead) {
    if (at === lead) return { ...move, order: before === undefined ? 0 : before + 1 };
    if (before === undefined) return { ...move, order: (after as number) - 1 };
    const mid = (before + (after as number)) / 2;
    if (mid > before && mid < (after as number)) return { ...move, order: mid };
  }
  const seq = [...rest.slice(0, at), cell.find((r) => r.id === movedId), ...rest.slice(at)];
  move.order = at + 1;
  move.renumber = seq.flatMap((r, i) => (r && r.id !== movedId && orderOf(r, orderField) !== i + 1 ? [{ id: r.id, order: i + 1 }] : []));
  return move;
}

/** The next place along a list of lanes or swimlanes that is not collapsed, or -1 when there is none */
export function kanbanStep(from: number, step: number, count: number, collapsed: (i: number) => boolean): number {
  for (let i = from + step; i >= 0 && i < count; i += step) if (!collapsed(i)) return i;
  return -1;
}
