import { toISODate } from './dates.js';
import { normalizeRange } from './spreadsheet-engine.js';
import type { CellRange } from './types.js';

// ==================== CLIPBOARD ENGINE (TSV / CSV / HTML) ====================

function clipboardCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return toISODate(val) ?? '';
  }
  const s = String(val);
  // Excel style: cells holding tabs, line breaks or quotes are wrapped in quotes with "" escaping.
  return /[\t\r\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function serializeRangeToTSV(
  range: CellRange,
  getValue: (rowIndex: number, colIndex: number) => unknown,
  headers?: string[]
): string {
  const n = normalizeRange(range);
  const lines: string[] = [];
  if (headers) {
    lines.push(headers.slice(n.minCol, n.maxCol + 1).map(clipboardCell).join('\t'));
  }
  for (let r = n.minRow; r <= n.maxRow; r++) {
    const cells: string[] = [];
    for (let c = n.minCol; c <= n.maxCol; c++) {
      cells.push(clipboardCell(getValue(r, c)));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}
