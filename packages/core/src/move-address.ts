import type { CellAddress } from './types.js';


export function moveAddress(
  current: CellAddress,
  dRow: number,
  dCol: number,
  rowCount: number,
  colCount: number
): CellAddress {
  const clamp = (v: number, count: number) => Math.max(0, Math.min(Math.max(0, count - 1), v));
  return {
    rowIndex: clamp(current.rowIndex + dRow, rowCount),
    colIndex: clamp(current.colIndex + dCol, colCount),
  };
}
