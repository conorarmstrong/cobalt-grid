// Reading and rewriting cell references, kept apart from `formula-engine.ts` so the grid can
// bind and show formulas without loading the evaluator.

export type FormulaErrorCode =
  | '#DIV/0!'
  | '#VALUE!'
  | '#REF!'
  | '#NAME?'
  | '#N/A'
  | '#NUM!'
  | '#NULL!'
  | '#CIRC!'
  | '#ERROR!';

export class FormulaError {
  constructor(public readonly code: FormulaErrorCode, public readonly detail?: string) {}
  toString(): string {
    return this.code;
  }
}

export function isFormulaError(val: unknown): val is FormulaError {
  return val instanceof FormulaError;
}

export interface CellCoord {
  col: number; // 0-based
  row: number; // 0-based
  absCol?: boolean;
  absRow?: boolean;
}

export function colIndexToLetter(index: number): string {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function colLetterToIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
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
