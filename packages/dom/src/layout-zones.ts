import type { GridState } from '@cobalt-grid/core';
import { columnPin, columnWidth, type ColInfo, type GridLayout } from './layout.js';

/** The columns of each zone with their offset inside it. It resolves widths and pins as `computeColumnLayout` does. */
export function computeZoneLayout<T>(state: GridState<T>, defaultWidth: number): GridLayout<T> {
  const cols: ColInfo<T>[] = [];
  const left: ColInfo<T>[] = [];
  const center: ColInfo<T>[] = [];
  const right: ColInfo<T>[] = [];
  let leftWidth = 0;
  let centerWidth = 0;
  let rightWidth = 0;
  state.visibleColumns.forEach((col, ci) => {
    const pin = columnPin(state, col);
    const width = columnWidth(state, col, defaultWidth);
    const info: ColInfo<T> = { col, ci, width, pin, offset: 0 };
    if (pin === 'left') {
      info.offset = leftWidth;
      leftWidth += width;
      left.push(info);
    } else if (pin === 'right') {
      info.offset = rightWidth;
      rightWidth += width;
      right.push(info);
    } else {
      info.offset = centerWidth;
      centerWidth += width;
      center.push(info);
    }
    cols.push(info);
  });
  return { cols, left, center, right, leftWidth, centerWidth, rightWidth, totalWidth: leftWidth + centerWidth + rightWidth };
}
