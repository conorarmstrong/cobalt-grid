import type { ColumnDef, ColumnKey, PinPosition, ViewportMetrics, VirtualRange } from './types.js';

export interface AxisVirtualizerOptions {
  count: number;
  defaultSize: number;
  getItemSize?: (index: number) => number;
  overscan?: number;
}

/**
 * High-performance 1D virtualizer supporting both fixed and variable item sizes.
 * Uses prefix sums + binary search for O(log N) viewport range computation,
 * easily handling 1,000,000+ rows at 60fps.
 */
export class AxisVirtualizer {
  private count: number;
  private defaultSize: number;
  private getItemSize?: (index: number) => number;
  private overscan: number;
  private offsets: Float64Array | null = null;
  private sizes: Float64Array | null = null;
  private totalSize = 0;

  constructor(options: AxisVirtualizerOptions) {
    this.count = Math.max(0, options.count);
    this.defaultSize = Math.max(1, options.defaultSize);
    this.getItemSize = options.getItemSize;
    this.overscan = options.overscan ?? 4;
    this.recompute();
  }

  /** Returns true when any item size or the count changed. */
  public update(options: Partial<AxisVirtualizerOptions>): boolean {
    const before = this.sizes;
    const beforeCount = this.count;
    const beforeDefault = this.defaultSize;
    if (options.count !== undefined) this.count = Math.max(0, options.count);
    if (options.defaultSize !== undefined) this.defaultSize = Math.max(1, options.defaultSize);
    if ('getItemSize' in options) this.getItemSize = options.getItemSize;
    if (options.overscan !== undefined) this.overscan = options.overscan;
    this.recompute();
    if (beforeCount !== this.count || beforeDefault !== this.defaultSize) return true;
    if (!before && !this.sizes) return false;
    if (!before || !this.sizes) return true;
    for (let i = 0; i < this.count; i++) if (before[i] !== this.sizes[i]) return true;
    return false;
  }

  private recompute(): void {
    if (!this.getItemSize) {
      // Fast O(1) path for uniform item sizes
      this.offsets = null;
      this.sizes = null;
      this.totalSize = this.count * this.defaultSize;
      return;
    }

    const offsets = new Float64Array(this.count);
    const sizes = new Float64Array(this.count);
    let running = 0;
    for (let i = 0; i < this.count; i++) {
      const s = Math.max(1, this.getItemSize(i) || this.defaultSize);
      offsets[i] = running;
      sizes[i] = s;
      running += s;
    }
    this.offsets = offsets;
    this.sizes = sizes;
    this.totalSize = running;
  }

  public getTotalSize(): number {
    return this.totalSize;
  }

  public getOffsetForIndex(index: number): number {
    if (index <= 0 || this.count === 0) return 0;
    const clamped = Math.min(index, this.count - 1);
    if (!this.offsets) {
      return clamped * this.defaultSize;
    }
    return this.offsets[clamped];
  }

  public getSizeForIndex(index: number): number {
    if (index < 0 || index >= this.count) return this.defaultSize;
    if (!this.sizes) {
      return this.defaultSize;
    }
    return this.sizes[index];
  }

  public findIndexAtOffset(offset: number): number {
    if (this.count === 0 || offset <= 0) return 0;
    if (offset >= this.totalSize) return this.count - 1;

    if (!this.offsets || !this.sizes) {
      return Math.min(this.count - 1, Math.floor(offset / this.defaultSize));
    }

    let low = 0;
    let high = this.count - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const start = this.offsets[mid];
      const end = start + this.sizes[mid];
      if (offset < start) {
        high = mid - 1;
      } else if (offset >= end) {
        low = mid + 1;
      } else {
        return mid;
      }
    }
    return Math.min(this.count - 1, Math.max(0, low));
  }

  public getRange(scrollOffset: number, viewportSize: number): VirtualRange {
    if (this.count === 0 || viewportSize <= 0) {
      return {
        startIndex: 0,
        endIndex: -1,
        offsetStart: 0,
        totalSize: this.totalSize,
        items: [],
      };
    }

    const clampedScroll = Math.max(0, Math.min(scrollOffset, Math.max(0, this.totalSize - 1)));
    const firstVisible = this.findIndexAtOffset(clampedScroll);
    const lastVisible = this.findIndexAtOffset(clampedScroll + viewportSize);

    const startIndex = Math.max(0, firstVisible - this.overscan);
    const endIndex = Math.min(this.count - 1, lastVisible + this.overscan);

    const items: VirtualRange['items'] = [];
    for (let i = startIndex; i <= endIndex; i++) {
      items.push({
        index: i,
        offset: this.getOffsetForIndex(i),
        size: this.getSizeForIndex(i),
      });
    }

    return {
      startIndex,
      endIndex,
      offsetStart: this.getOffsetForIndex(startIndex),
      totalSize: this.totalSize,
      items,
    };
  }
}

export interface GridVirtualizerInput<T = Record<string, unknown>> {
  rowCount: number;
  defaultRowHeight: number;
  getRowHeight?: (rowIndex: number) => number;
  rowOverscan?: number;
  columns: ColumnDef<T>[];
  columnWidths: Record<ColumnKey, number>;
  pinnedColumns: Record<ColumnKey, PinPosition>;
  defaultColumnWidth: number;
  colOverscan?: number;
}

/**
 * 2D Grid Virtualizer combining vertical row virtualization with horizontal
 * column virtualization across Left-Pinned, Center-Scrollable, and Right-Pinned zones.
 */
export class GridVirtualizer<T = Record<string, unknown>> {
  private rowVirt: AxisVirtualizer;
  private centerColVirt: AxisVirtualizer;
  private leftPinnedCols: Array<{ index: number; colKey: ColumnKey; offset: number; width: number }> = [];
  private rightPinnedCols: Array<{ index: number; colKey: ColumnKey; offset: number; width: number }> = [];
  private centerColIndices: number[] = [];
  private leftPinnedWidth = 0;
  private rightPinnedWidth = 0;

  constructor(input: GridVirtualizerInput<T>) {
    this.rowVirt = new AxisVirtualizer({
      count: input.rowCount,
      defaultSize: input.defaultRowHeight,
      getItemSize: input.getRowHeight,
      overscan: input.rowOverscan ?? 6,
    });
    this.centerColVirt = new AxisVirtualizer({
      count: 0,
      defaultSize: input.defaultColumnWidth,
      overscan: input.colOverscan ?? 3,
    });
    this.updateColumns(
      input.columns,
      input.columnWidths,
      input.pinnedColumns,
      input.defaultColumnWidth,
      input.colOverscan ?? 3
    );
  }

  public updateRows(
    rowCount: number,
    defaultRowHeight: number,
    getRowHeight?: (rowIndex: number) => number,
    overscan = 6
  ): boolean {
    return this.rowVirt.update({
      count: rowCount,
      defaultSize: defaultRowHeight,
      getItemSize: getRowHeight,
      overscan,
    });
  }

  public updateColumns(
    columns: ColumnDef<T>[],
    columnWidths: Record<ColumnKey, number>,
    pinnedColumns: Record<ColumnKey, PinPosition>,
    defaultColumnWidth: number,
    overscan = 3
  ): void {
    this.leftPinnedCols = [];
    this.rightPinnedCols = [];
    this.centerColIndices = [];
    const centerWidths: number[] = [];

    let leftOffset = 0;
    let rightOffset = 0;

    columns.forEach((col, index) => {
      const width = columnWidths[col.key] ?? col.width ?? defaultColumnWidth;
      const pin = pinnedColumns[col.key] ?? col.pinned ?? null;
      if (pin === 'left') {
        this.leftPinnedCols.push({ index, colKey: col.key, offset: leftOffset, width });
        leftOffset += width;
      } else if (pin === 'right') {
        this.rightPinnedCols.push({ index, colKey: col.key, offset: rightOffset, width });
        rightOffset += width;
      } else {
        this.centerColIndices.push(index);
        centerWidths.push(width);
      }
    });

    this.leftPinnedWidth = leftOffset;
    this.rightPinnedWidth = rightOffset;

    this.centerColVirt.update({
      count: centerWidths.length,
      defaultSize: defaultColumnWidth,
      getItemSize: (i) => centerWidths[i],
      overscan,
    });
  }

  public getCenterColumnOriginalIndex(centerIndex: number): number {
    return this.centerColIndices[centerIndex] ?? -1;
  }

  public getRowOffset(rowIndex: number): number {
    return this.rowVirt.getOffsetForIndex(rowIndex);
  }

  /** The index of the row that covers a vertical offset. */
  public getRowIndexAtOffset(offset: number): number {
    return this.rowVirt.findIndexAtOffset(offset);
  }

  public getRowHeight(rowIndex: number): number {
    return this.rowVirt.getSizeForIndex(rowIndex);
  }

  public computeViewport(
    scrollTop: number,
    scrollLeft: number,
    viewportHeight: number,
    viewportWidth: number
  ): ViewportMetrics {
    const rowRange = this.rowVirt.getRange(scrollTop, viewportHeight);
    const centerViewportWidth = Math.max(
      0,
      viewportWidth - this.leftPinnedWidth - this.rightPinnedWidth
    );
    const centerColRange = this.centerColVirt.getRange(scrollLeft, centerViewportWidth);

    return {
      scrollTop,
      scrollLeft,
      viewportHeight,
      viewportWidth,
      rowRange,
      centerColRange,
      leftPinnedCols: this.leftPinnedCols,
      rightPinnedCols: this.rightPinnedCols,
      leftPinnedWidth: this.leftPinnedWidth,
      rightPinnedWidth: this.rightPinnedWidth,
      centerTotalWidth: this.centerColVirt.getTotalSize(),
    };
  }
}
