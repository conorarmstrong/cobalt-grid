import { getCellValue, numberToEditText, serializeRangeToTSV, type CellRange } from '@cobalt-grid/core';
import { cellFormatsPart, escapeHtml } from '@cobalt-grid/core/internal';
import type { GridContext } from './context.js';
import { normalizeRect } from './selection-util.js';

// Text that starts like a formula runs as one when pasted into Excel, so a copy puts a quote in front
// of it. Text that already starts with quotes before such a character gets one more, so the grid's
// own paste can take exactly one off again. The same rule as the React grid.
const FORMULA_LOOKALIKE = /^'*=/;

/** A range as tab-separated text. With `guard`, text that looks like a formula gets a quote in front. */
export function copyText<T extends Record<string, unknown>>(ctx: GridContext<T>, range: CellRange, withHeaders: boolean, guard = false): string {
  const s = ctx.engine.getState();
  const cols = s.visibleColumns;
  const headers = withHeaders ? cols.map((c) => c.title) : undefined;
  const value = (r: number, c: number): unknown => {
    // A detail panel carries the data of the row above it
    if (s.visibleRows[r]?.kind === 'detail') return '';
    const v = ctx.copyCell(r, c);
    if (guard && typeof v === 'string' && FORMULA_LOOKALIKE.test(v)) {
      const col = cols[c];
      const row = s.visibleRows[r];
      const raw = row && col ? (row.formulas?.[col.key] ?? getCellValue(row, col)) : undefined;
      if ((col?.dataType === undefined || col.dataType === 'text') && !(typeof raw === 'string' && raw.startsWith('='))) return `'${v}`;
    }
    // In the form the column's locale reads back, so a paste gives the same number
    return typeof v === 'number' ? numberToEditText(v, cols[c]?.locale) : v;
  };
  const text = serializeRangeToTSV(range, value, headers);
  if (!guard) return text;
  const out = ctx.clip ? ctx.clip.copy(range, text) : text;
  cellFormatsPart.get()?.copied(s, range, out, withHeaders);
  return out;
}

export function copyHtml<T extends Record<string, unknown>>(ctx: GridContext<T>, range: CellRange, withHeaders: boolean): string {
  const s = ctx.engine.getState();
  const n = normalizeRect(range);
  const cell = (tag: string, v: unknown) => `<${tag}>${escapeHtml(v === null || v === undefined ? '' : String(v))}</${tag}>`;
  let html = '<table>';
  if (withHeaders) {
    html += '<tr>';
    for (let c = n.c0; c <= n.c1; c++) html += cell('th', s.visibleColumns[c]?.title);
    html += '</tr>';
  }
  for (let r = n.r0; r <= n.r1; r++) {
    html += '<tr>';
    for (let c = n.c0; c <= n.c1; c++) {
      const v = s.visibleRows[r]?.kind === 'detail' ? '' : ctx.copyCell(r, c);
      // Tells Excel that this is text, so a cell that only looks like a formula does not run
      const format = s.visibleRows[r]?.formats?.[s.visibleColumns[c]?.key];
      const style = [format && cellFormatsPart.get()?.clipStyle(format), typeof v === 'string' && /^[=+\-@]/.test(v) && "mso-number-format:'\\@'"].filter(Boolean).join(';');
      html += style ? `<td style="${style}">${cell('td', v).slice(4)}` : cell('td', v);
    }
    html += '</tr>';
  }
  return `${html}</table>`;
}
