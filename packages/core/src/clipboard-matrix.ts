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

/**
 * Parses clipboard text into a matrix. Handles Excel style quoted cells (tabs and
 * line breaks inside quotes, "" as an escaped quote), CRLF/CR/LF endings and drops
 * exactly one trailing line break.
 */
export function parseClipboardMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  const len = text.length;
  let sawAnything = false;

  const endRow = () => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = '';
  };

  while (i < len) {
    const ch = text[i];
    sawAnything = true;
    if (ch === '"' && cell === '') {
      // Quoted field
      i++;
      let closed = false;
      while (i < len) {
        if (text[i] === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        cell += text[i++];
      }
      if (!closed) break; // unterminated quote: keep what we read
      continue;
    }
    if (ch === '\t') {
      row.push(cell);
      cell = '';
      i++;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      i++;
      endRow();
      if (i >= len) {
        sawAnything = false; // single trailing line break
        break;
      }
    } else {
      cell += ch;
      i++;
    }
  }
  if (sawAnything || rows.length === 0) endRow();
  return rows;
}
