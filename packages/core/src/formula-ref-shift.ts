// Rewriting references when a formula is filled or pasted, apart from `formula-refs.ts` so a first load that only names columns leaves it out.
import { colIndexToLetter, colLetterToIndex } from './formula-refs.js';

const SHIFT_RE =
  /"(?:[^"]|"")*"|\[[^\]]*\]|'(?:[^']|'')*'!|(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_.(])|(\$?)(\d+):(\$?)(\d+)(?![\d.])|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|(\$?)([A-Za-z]+)(\$?)(\d+)(?![A-Za-z0-9_.]|!(?!=)|\s*\()|[A-Za-z_][A-Za-z0-9_.]*/g;

/**
 * Shifts relative cell references inside a formula when dragging a fill handle or copy/pasting.
 * Preserves absolute references ($A$1, $A1, A$1). String literals, numbers such as 1E3 and
 * function names such as LOG10( are never touched. References that would move above row 1
 * or left of column A are clamped to row 1 or column A.
 */
export function shiftFormulaReferences(
  formula: string,
  dRow: number,
  dCol: number,
  shiftAbsolute = false
): string {
  if (!formula.startsWith('=')) return formula;
  const col1 = (abs: string, letters: string): string =>
    abs + colIndexToLetter(abs === '$' && !shiftAbsolute ? colLetterToIndex(letters) : Math.max(0, colLetterToIndex(letters) + dCol));
  const row1 = (abs: string, digits: string): string =>
    abs + String((abs === '$' && !shiftAbsolute ? parseInt(digits, 10) - 1 : Math.max(0, parseInt(digits, 10) - 1 + dRow)) + 1);
  return formula.replace(
    SHIFT_RE,
    (match: string, wcA1: string | undefined, wcL1: string | undefined, wcA2: string | undefined, wcL2: string | undefined,
      wrA1: string | undefined, wrN1: string | undefined, wrA2: string | undefined, wrN2: string | undefined,
      absC: string | undefined, colStr: string | undefined, absR: string | undefined, rowStr: string | undefined) => {
      // whole column (A:C) and whole row (1:3) references
      if (wcL1 !== undefined && wcL2 !== undefined) return `${col1(wcA1 ?? '', wcL1)}:${col1(wcA2 ?? '', wcL2)}`;
      if (wrN1 !== undefined && wrN2 !== undefined) return `${row1(wrA1 ?? '', wrN1)}:${row1(wrA2 ?? '', wrN2)}`;
      if (colStr === undefined || rowStr === undefined) return match;
      const col = colLetterToIndex(colStr);
      const row = parseInt(rowStr, 10) - 1;
      // `shiftAbsolute` relocates every reference, for moving a whole sheet (for example
      // when an exported file gains a header row above the data).
      const nextCol = absC === '$' && !shiftAbsolute ? col : Math.max(0, col + dCol);
      const nextRow = absR === '$' && !shiftAbsolute ? row : Math.max(0, row + dRow);
      return `${absC}${colIndexToLetter(nextCol)}${absR}${nextRow + 1}`;
    }
  );
}
