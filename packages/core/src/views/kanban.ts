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

/** The colours of bars, events and lanes that have no colour of their own, in the order they are given out */
export const BAR_PALETTE = [
  { solid: '#6366f1', soft: 'rgba(99, 102, 241, 0.28)', glow: 'rgba(99, 102, 241, 0.45)' },
  { solid: '#0ea5e9', soft: 'rgba(14, 165, 233, 0.28)', glow: 'rgba(14, 165, 233, 0.45)' },
  { solid: '#10b981', soft: 'rgba(16, 185, 129, 0.28)', glow: 'rgba(16, 185, 129, 0.45)' },
  { solid: '#f59e0b', soft: 'rgba(245, 158, 11, 0.28)', glow: 'rgba(245, 158, 11, 0.45)' },
  { solid: '#ec4899', soft: 'rgba(236, 72, 153, 0.28)', glow: 'rgba(236, 72, 153, 0.45)' },
  { solid: '#a855f7', soft: 'rgba(168, 85, 247, 0.28)', glow: 'rgba(168, 85, 247, 0.45)' },
];

/** The colour of a lane: its stage colour, or one from the palette by its place */
export function laneAccent(lane: string, index: number): string {
  return LANE_COLORS[lane] ?? BAR_PALETTE[index % BAR_PALETTE.length].solid;
}

/** The first letters of the first two words of a name */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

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
