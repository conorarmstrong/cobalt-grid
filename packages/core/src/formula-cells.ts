// Reading and writing cell references, kept apart from `formula-engine.ts` so the grid can
// bind and show formulas without loading the evaluator, and from `formula-error.ts` so a first load
// that only tests for an error leaves them out.
import { colIndexToLetter, colLetterToIndex } from './formula-refs.js';

export interface CellCoord {
  col: number; // 0-based
  row: number; // 0-based
  absCol?: boolean;
  absRow?: boolean;
}

export function parseCellRef(ref: string): CellCoord | null {
  const match = /^(\$?)([A-Za-z]+)(\$?)(\d+)$/.exec(ref.trim());
  if (!match) return null;
  const absCol = match[1] === '$';
  const col = colLetterToIndex(match[2]);
  const absRow = match[3] === '$';
  const row = parseInt(match[4], 10) - 1;
  if (row < 0 || col < 0) return null;
  return { col, row, absCol, absRow };
}

export function formatCellRef(coord: CellCoord): string {
  return `${coord.absCol ? '$' : ''}${colIndexToLetter(coord.col)}${coord.absRow ? '$' : ''}${coord.row + 1}`;
}

export function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}
