// Sizing columns to their content. It is its own download, so a grid that never does so does not carry it.
import type { GridEngine, GridRow } from '@cobalt-grid/core';

/** Sizes columns to what they show. `cache` keeps the canvas that measures text, so it is made once. */
export function autosizeColumns<T extends Record<string, unknown>>(
  engine: GridEngine<T>,
  gridEl: HTMLElement,
  colKeys: string[] | undefined,
  cache: { canvas: HTMLCanvasElement | null }
): void {
  const s = engine.getState();
  const cs = getComputedStyle(gridEl);
  const family = cs.fontFamily || 'sans-serif';
  const size = cs.fontSize || '13px';
  let ctx2d: CanvasRenderingContext2D | null = null;
  try {
    const canvas = cache.canvas ?? (cache.canvas = document.createElement('canvas'));
    ctx2d = canvas.getContext('2d');
  } catch {
    ctx2d = null;
  }
  const fontPx = parseFloat(size) || 13;
  const measure = (text: string, bold: boolean): number => {
    if (!ctx2d) return text.length * fontPx * 0.58;
    ctx2d.font = `${bold ? '600 ' : ''}${size} ${family}`;
    return ctx2d.measureText(text).width;
  };
  const sample: GridRow<T>[] = [];
  for (let i = 0; i < s.visibleRows.length && sample.length < 300; i++) {
    const row = s.visibleRows[i];
    if (row && row.kind !== 'detail' && row.kind !== 'loading') sample.push(row);
  }
  const keys = colKeys ?? s.visibleColumns.map((c) => c.key);
  engine.batch(() => {
    for (const key of keys) {
      const ci = s.visibleColumns.findIndex((c) => c.key === key);
      const col = s.visibleColumns[ci];
      if (!col) continue;
      let max = measure(col.title, true) + 56;
      for (const row of sample) {
        const text = row.kind === 'group' ? '' : engine.formatCellValue(row, col.key);
        max = Math.max(max, measure(text, false) + 24);
      }
      engine.setColumnWidth(col.key, Math.min(Math.max(max, col.minWidth ?? 60), col.maxWidth ?? 600));
    }
  });
}
