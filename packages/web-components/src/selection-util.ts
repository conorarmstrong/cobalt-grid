import type { CellRange } from '@cobalt-grid/core';
import type { Rect } from './layout.js';

export function normalizeRect(range: CellRange): Rect {
  return {
    r0: Math.min(range.start.rowIndex, range.end.rowIndex),
    r1: Math.max(range.start.rowIndex, range.end.rowIndex),
    c0: Math.min(range.start.colIndex, range.end.colIndex),
    c1: Math.max(range.start.colIndex, range.end.colIndex),
  };
}

export function isFormField(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input, select, textarea') !== null;
}
