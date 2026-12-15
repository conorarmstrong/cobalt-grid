import { GANTT_PALETTE } from '../gantt.js';
import type { ColumnKey, GridRow } from '../types.js';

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
