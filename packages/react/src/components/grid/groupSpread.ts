import { getCellValue, isCellEditable, type ColumnDef, type GridEngine, type GridRow } from '@cobalt-grid/core';
import type { UseCobaltGridResult } from '../../hooks/useCobaltGrid.js';

/** What `spreadGroup` did. `blocked` carries the reason, which the editor shows. */
export type SpreadOutcome = { status: 'applied' | 'unchanged' | 'refused' } | { status: 'blocked' | 'reverted'; message: string };

export interface SpreadHost<T> {
  engine: GridEngine<T>;
  hook: UseCobaltGridResult<T>;
  /** The group row the total was edited on */
  row: GridRow<T>;
  col: ColumnDef<T>;
  /** The new total, as the editor parsed it */
  value: unknown;
  /** The message for a total that is not a number */
  unreadable: string;
}

const places = (n: number) => (String(n).split('.')[1] ?? '').length;

/**
 * Splits a number into `weights.length` parts that add up to it, each rounded to `decimals`. The last
 * part takes the rounding, so the parts always add up to the total.
 */
export function splitTotal(total: number, weights: number[], decimals: number): number[] {
  const scale = 10 ** decimals;
  const sum = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w) => (sum === 0 ? 1 / weights.length : w / sum));
  let used = 0;
  return shares.map((share, i) => {
    if (i === shares.length - 1) return Math.round((total - used) * scale) / scale;
    const part = Math.round(total * share * scale) / scale;
    used += part;
    return part;
  });
}

/**
 * Edits a group row's total by writing the rows under it, as one undo step. Rows the user cannot
 * edit keep their value, and the editable rows take what is left. Every row goes through the usual
 * checks with source `'spread'`, and one refusal stops the whole edit.
 */
export function spreadGroup<T>(host: SpreadHost<T>): SpreadOutcome {
  const { engine, hook, row, col } = host;
  const total = host.value;
  if (typeof total !== 'number' || !Number.isFinite(total)) return { status: 'blocked', message: host.unreadable };
  const s = engine.getState();
  const leaves = engine.getGroupRows(row);
  const open = leaves.filter((r) => isCellEditable(col, r, s.treeData, s.readOnly));
  if (open.length === 0) return { status: 'refused' };
  const num = (r: GridRow<T>) => {
    const v = Number(getCellValue(r, col));
    return Number.isFinite(v) ? v : 0;
  };
  const fixed = leaves.reduce((a, r) => (open.includes(r) ? a : a + num(r)), 0);
  const target = total - fixed;
  const current = open.map(num);
  const decimals = (col as ColumnDef<T> & { editDecimals?: number }).editDecimals ?? Math.max(0, ...current.map(places), places(total));
  // Shares of a total with a negative row are meaningless, so that group splits evenly
  const proportional = col.spreadGroupEdit !== 'even' && current.every((v) => v >= 0);
  const parts = splitTotal(target, proportional ? current : current.map(() => 1), decimals);
  const edits = open.map((r, i) => ({ rowId: r.id, colKey: col.key, value: parts[i] })).filter((e, i) => e.value !== current[i]);
  if (edits.length === 0) return { status: 'unchanged' };
  const result = hook.commitCellEdits(edits, 'Spread Group Edit', (done) => done.length === edits.length, 'spread');
  if (result.invalid.length > 0) return { status: 'blocked', message: result.invalid[0].message };
  return { status: result.ok ? 'applied' : 'refused' };
}
