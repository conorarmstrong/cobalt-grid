import { describe, expect, it } from 'vitest';
import { clampRowHeight, draggedRowHeight, ROW_RESIZE_MAX, ROW_RESIZE_MIN } from '../controller/row-resize.js';
import { fillDragRect, rectToRange, sameRect } from '../controller/fill.js';
import { rowDropPosition, rowFraction } from '../controller/row-drag.js';

describe('fillDragRect', () => {
  const src = { r0: 2, r1: 3, c0: 1, c1: 2 };
  it('is the source while the pointer is over it', () => {
    expect(fillDragRect(src, 2, 1)).toEqual(src);
    expect(fillDragRect(src, 3, 2)).toEqual(src);
  });
  it('grows down and up along the rows', () => {
    expect(fillDragRect(src, 6, 2)).toEqual({ r0: 2, r1: 6, c0: 1, c1: 2 });
    expect(fillDragRect(src, 0, 1)).toEqual({ r0: 0, r1: 3, c0: 1, c1: 2 });
  });
  it('grows along the columns when the pointer is further from the block in that direction', () => {
    expect(fillDragRect(src, 3, 7)).toEqual({ r0: 2, r1: 3, c0: 1, c1: 7 });
    expect(fillDragRect(src, 2, 0)).toEqual({ r0: 2, r1: 3, c0: 0, c1: 2 });
  });
  it('prefers the rows when both are as far', () => {
    expect(fillDragRect(src, 5, 4)).toEqual({ r0: 2, r1: 5, c0: 1, c1: 2 });
  });
  it('turns a block into a range and compares blocks', () => {
    expect(rectToRange(src)).toEqual({ start: { rowIndex: 2, colIndex: 1 }, end: { rowIndex: 3, colIndex: 2 } });
    expect(sameRect(src, { ...src })).toBe(true);
    expect(sameRect(src, { ...src, c1: 3 })).toBe(false);
  });
});

describe('row resize rules', () => {
  it('keeps a height between the limits and whole', () => {
    expect(clampRowHeight(3)).toBe(ROW_RESIZE_MIN);
    expect(clampRowHeight(5000)).toBe(ROW_RESIZE_MAX);
    expect(clampRowHeight(40.4)).toBe(40);
  });
  it('turns the pointer distance into a height, in layout pixels', () => {
    expect(draggedRowHeight(30, 40, 1)).toBe(70);
    expect(draggedRowHeight(30, 40, 2)).toBe(50);
    expect(draggedRowHeight(30, -100, 1)).toBe(ROW_RESIZE_MIN);
    expect(draggedRowHeight(30, 40, 0)).toBe(70);
  });
});

describe('row drop rules', () => {
  it('drops before the top half of a row and after the bottom half', () => {
    expect(rowDropPosition(0.1, false)).toBe('before');
    expect(rowDropPosition(0.5, false)).toBe('after');
    expect(rowDropPosition(0.9, false)).toBe('after');
  });
  it('drops into the middle of a row that can take children', () => {
    expect(rowDropPosition(0.1, true)).toBe('before');
    expect(rowDropPosition(0.5, true)).toBe('inside');
    expect(rowDropPosition(0.9, true)).toBe('after');
  });
  it('reads how far down a row the pointer is, and holds it inside the row', () => {
    expect(rowFraction(15, 30)).toBe(0.5);
    expect(rowFraction(-5, 30)).toBe(0);
    expect(rowFraction(50, 30)).toBe(1);
    expect(rowFraction(0, 0)).toBe(1);
    expect(rowFraction(-1, 0)).toBe(0);
  });
});
