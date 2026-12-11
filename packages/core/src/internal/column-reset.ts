import type { ColumnDef, ColumnKey, ColumnResetPart, PinPosition } from '../types.js';

/** Sets a key as an own property, so a key such as `__proto__` is data. */
function setOwn<V>(map: Record<string, V>, key: string, value: V): void {
  Object.defineProperty(map, key, { value, writable: true, enumerable: true, configurable: true });
}

export const COLUMN_RESET_PARTS: ReadonlyArray<ColumnResetPart> = ['order', 'widths', 'visibility', 'pinning'];

/** The layout the column definitions give: their order, `width`, `hidden` and `pinned`. */
export function columnLayoutOf(columns: ReadonlyArray<Pick<ColumnDef, 'key' | 'width' | 'hidden' | 'pinned'>>): {
  order: ColumnKey[];
  widths: Record<ColumnKey, number>;
  hidden: Set<ColumnKey>;
  pinned: Record<ColumnKey, PinPosition>;
} {
  const widths: Record<ColumnKey, number> = {};
  const pinned: Record<ColumnKey, PinPosition> = {};
  const hidden = new Set<ColumnKey>();
  for (const col of columns) {
    if (col.width !== undefined) setOwn(widths, col.key, col.width);
    if (col.hidden) hidden.add(col.key);
    if (col.pinned) setOwn(pinned, col.key, col.pinned);
  }
  return { order: columns.map((c) => c.key), widths, hidden, pinned };
}
