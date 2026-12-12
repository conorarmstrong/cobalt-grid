import { normalizeRange } from './spreadsheet-engine.js';
import type { CellRange } from './types.js';

export interface SelectionStats {
  count: number;
  numericCount: number;
  sum: number;
  avg: number | null;
  min: number | null;
  max: number | null;
}

function toStatNumber(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    if (val.trim() === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function computeSelectionStats(
  ranges: CellRange[],
  getValue: (rowIndex: number, colIndex: number) => unknown
): SelectionStats {
  // Overlap tracking is only needed with several ranges; skipping it keeps
  // select-all style selections from allocating millions of keys.
  const visited = ranges.length > 1 ? new Set<number>() : null;
  let count = 0;
  let numericCount = 0;
  let sum = 0;
  let min: number | null = null;
  let max: number | null = null;

  for (const r of ranges) {
    const n = normalizeRange(r);
    for (let row = n.minRow; row <= n.maxRow; row++) {
      for (let col = n.minCol; col <= n.maxCol; col++) {
        if (visited) {
          const key = row * 1048576 + col;
          if (visited.has(key)) continue;
          visited.add(key);
        }

        const val = getValue(row, col);
        if (val === null || val === undefined || val === '') continue;
        count++;
        const num = toStatNumber(val);
        if (num !== null) {
          numericCount++;
          sum += num;
          min = min === null ? num : Math.min(min, num);
          max = max === null ? num : Math.max(max, num);
        }
      }
    }
  }

  return {
    count,
    numericCount,
    sum,
    avg: numericCount > 0 ? sum / numericCount : null,
    min,
    max,
  };
}

