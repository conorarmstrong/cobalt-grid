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

/** Digits after the point, counted from the fixed-point value, so 4e-7 has 7 and not 0 */
export function places(n: number): number {
  const m = /^-?\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(n));
  return m ? Math.max(0, (m[1]?.length ?? 0) - Number(m[2] ?? 0)) : 0;
}

/**
 * Splits a number into parts in the ratio of `weights`, each rounded to `decimals`. The last part
 * takes the rounding, so the parts always add up to the total.
 */
export function splitTotal(total: number, weights: number[], decimals: number): number[] {
  const k = 10 ** decimals;
  const sum = weights.reduce((a, b) => a + b, 0);
  let used = 0;
  return weights.map((w, i) => {
    const part = Math.round((i === weights.length - 1 ? total - used : total * (sum === 0 ? 1 / weights.length : w / sum)) * k) / k;
    used += part;
    return part;
  });
}

/**
 * Edits a group row's total, or a tree parent's, by writing the rows under it, as one undo step. Rows the user cannot
 * edit keep their value, and the editable rows take what is left. Every row goes through the usual
 * checks with source `'spread'`, and one refusal stops the whole edit.
 */
export function spreadGroup<T>(host: SpreadHost<T>): SpreadOutcome {
  const { engine, hook, row, col, value: total } = host;
  if (typeof total !== 'number' || !Number.isFinite(total)) return { status: 'blocked', message: host.unreadable };
  const s = engine.getState();
  const avg = col.aggFunc === 'avg';
  // An average leaves out blank cells, so they are not written to
  const leaves = engine.getGroupRows(row).filter((r) => !avg || (getCellValue(r, col) ?? '') !== '');
  const open = leaves.filter((r) => isCellEditable(col, r, s.treeData, s.readOnly));
  if (open.length === 0) return { status: 'refused' };
  const num = (r: GridRow<T>) => Number(getCellValue(r, col)) || 0;
  const current = open.map(num);
  // What the rows the user cannot edit hold stays, and the rest take what is left
  const target = (avg ? total * leaves.length : total) - leaves.reduce((a, r) => (open.includes(r) ? a : a + num(r)), 0);
  const decimals = (col as { editDecimals?: number }).editDecimals ?? Math.max(places(total), ...current.map(places));
  // Shares of a total with a negative row are meaningless, so that group splits evenly
  const proportional = col.spreadGroupEdit !== 'even' && current.every((v) => v >= 0);
  const parts = splitTotal(target, proportional ? current : current.map(() => 1), decimals);
  const edits = open.map((r, i) => ({ rowId: r.id, colKey: col.key, value: parts[i] })).filter((e, i) => e.value !== current[i]);
  if (edits.length === 0) return { status: 'unchanged' };
  const result = hook.commitCellEdits(edits, 'Spread Group Edit', (done) => done.length === edits.length, 'spread');
  if (result.invalid.length > 0) return { status: 'blocked', message: result.invalid[0].message };
  return { status: result.ok ? 'applied' : 'refused' };
}
