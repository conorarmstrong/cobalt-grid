import { groupBands, type ColumnDef, type GridEngine, type PinnedAreaSetting } from '@cobalt-grid/core';
import type { ColumnLayout } from './layout.js';

// What a pinned area that scrolls, resizes and collapses needs, apart from the code that draws the handles. The React grid and the custom
// element both use it.

/** The width the user gave a pinned area, and whether they collapsed it. */
export type PinnedAreaState = PinnedAreaSetting;

export type PinnedSide = 'left' | 'right';

/** How far each pinned area's columns reach past the width the area takes. They scroll inside it. 0 without a cap. */
export function pinnedOverflow<T>(layout: ColumnLayout<T>): { left: number; right: number } {
  const sum = (from: number, to: number) => layout.widths.slice(from, to).reduce((a, b) => a + b, 0);
  return { left: sum(0, layout.leftCount) - layout.leftWidth, right: sum(layout.centerEnd, layout.columns.length) - layout.rightWidth };
}

/** How far a click on Widen pinned area or Narrow pinned area moves the edge, in pixels. A key moves it by 16, which is too little for a click. */
export const PINNED_CLICK_STEP = 48;

/**
 * The pinned area a column is in: its side, the width it takes now, and the most it can take, which is all of its columns.
 * Null for a column that is not pinned. The cell menu's Widen pinned area and Narrow pinned area use it.
 */
export function pinnedAreaOf<T>(layout: ColumnLayout<T>, colKey: string): { side: PinnedSide; size: number; total: number } | null {
  const i = layout.columns.findIndex((c) => c.key === colKey);
  if (i < 0) return null;
  const sum = (from: number, to: number) => layout.widths.slice(from, to).reduce((a, b) => a + b, 0);
  if (i < layout.leftCount) return { side: 'left', size: layout.leftWidth, total: sum(0, layout.leftCount) };
  if (i >= layout.centerEnd) return { side: 'right', size: layout.rightWidth, total: sum(layout.centerEnd, layout.columns.length) };
  return null;
}

const quote = (v: string) => `"${v.replace(/["\\]/g, '\\$&')}"`;

/**
 * The rules that make a pinned area scroll on its own. Each pinned cell is shifted by `--cg-pin-l` or `--cg-pin-r`
 * and cut to the area's window, and the centre is pulled over the part of the area that is out of sight. All of it is
 * CSS, so scrolling the area changes one variable on the grid and nothing is drawn again.
 */
export function pinnedAreaCss<T>(scope: string, layout: ColumnLayout<T>, rtl: boolean): string {
  const { leading, leftWidth, rightWidth, columns } = layout;
  const { left: leftOverflow, right: rightOverflow } = pinnedOverflow(layout);
  const root = `[data-cg-pin=${quote(scope)}]`;
  // The clip is in physical sides and the shift is physical, so a right-to-left grid mirrors both
  const mirror = rtl ? -1 : 1;
  const clip = (end: string, start: string) => (rtl ? `clip-path:inset(0 ${start} 0 ${end})` : `clip-path:inset(0 ${end} 0 ${start})`);
  let css = '';
  const rule = (selector: string, side: 'l' | 'r', from: number, width: number) => {
    // `from` is how far the cell starts from its area's outer edge, and `width` how wide it is
    if (side === 'l') {
      const to = from + width - leftWidth;
      css += `${selector}{transform:translateX(calc(var(--cg-pin-l,0)*${-mirror}px));${clip(`max(0px,calc(${to}px - var(--cg-pin-l,0)*1px))`, `max(0px,calc(var(--cg-pin-l,0)*1px - ${from}px))`)}}`;
    } else {
      css += `${selector}{transform:translateX(calc(var(--cg-pin-r,0)*${mirror}px));${clip(`max(0px,calc(var(--cg-pin-r,0)*1px - ${from}px))`, `max(0px,calc(${from + width - rightWidth}px - var(--cg-pin-r,0)*1px))`)}}`;
    }
  };
  const cell = (ci: number, side: 'l' | 'r', from: number) => {
    const zone = side === 'l' ? 'left' : 'right';
    rule(`${root} .cg-pinned-${zone}[data-ci="${ci}"],${root} .cg-header-cell[data-col-key=${quote(columns[ci].key)}]`, side, from, layout.widths[ci]);
  };
  // A group header over pinned columns moves and is cut with them
  const zoneOf = (ci: number) => (ci < layout.leftCount ? 0 : ci >= layout.centerEnd ? 2 : 1);
  const bandRules = (side: 'l' | 'r') => {
    for (let level = 0; level < layout.bandRows; level++) {
      for (const b of groupBands(columns as ColumnDef<T>[], level, zoneOf)) {
        const last = b.start + b.span - 1;
        if (side === 'l' ? last >= layout.leftCount : b.start < layout.centerEnd) continue;
        const width = layout.widths.slice(b.start, last + 1).reduce((x, y) => x + y, 0);
        rule(`${root} .cg-header-band[data-band="${level}:${b.start}"]`, side, side === 'l' ? layout.stickyLeft[b.start] - leading : layout.stickyRight[last] - layout.trailing, width);
      }
    }
  };
  if (leftOverflow > 0) {
    for (let ci = 0; ci < layout.leftCount; ci++) cell(ci, 'l', layout.stickyLeft[ci] - leading);
    bandRules('l');
  }
  if (rightOverflow > 0) {
    for (let ci = layout.centerEnd; ci < columns.length; ci++) cell(ci, 'r', layout.stickyRight[ci] - layout.trailing);
    bandRules('r');
  }
  if (leftOverflow > 0 || rightOverflow > 0) css += `${root} .cg-center{margin-inline-start:-${leftOverflow}px;margin-inline-end:-${rightOverflow}px}`;
  return css;
}

/** The areas of an engine with one side changed. Leaves out what the change leaves out. */
export function nextPinnedArea(engine: object, side: PinnedSide, c: Partial<PinnedAreaState>): PinnedAreaState {
  const e = engine as GridEngine<unknown>;
  const now = e.getPinnedAreas()[side];
  const next = { width: c.width !== undefined ? c.width : (now?.width ?? null), collapsed: c.collapsed ?? now?.collapsed ?? false };
  e.setPinnedAreas({ ...e.getPinnedAreas(), [side]: next });
  return next;
}

/** The width a pinned area is held to: nothing once the user collapsed it, then their width, then `pinnedMaxWidth` */
export function pinnedCap(engine: object, side: PinnedSide, max: number | { left?: number; right?: number } | undefined): number | undefined {
  const a = (engine as GridEngine<unknown>).getPinnedAreas()[side];
  return a?.collapsed ? 0 : (a?.width ?? (typeof max === 'number' ? max : max?.[side]));
}

/** Where a pinned area scrolls to so the column `col` is in its window, or null when the column is not pinned or is in sight already */
export function revealPinned<T>(layout: ColumnLayout<T>, col: number, at: { l: number; r: number }): { side: 'l' | 'r'; to: number } | null {
  const { left, right } = pinnedOverflow(layout);
  if (col >= 0 && col < layout.leftCount && left > 0) {
    const from = layout.stickyLeft[col] - layout.leading;
    if (from < at.l) return { side: 'l', to: from };
    if (from + layout.widths[col] > at.l + layout.leftWidth) return { side: 'l', to: from + layout.widths[col] - layout.leftWidth };
  } else if (col >= layout.centerEnd && right > 0) {
    const near = layout.stickyRight[col] - layout.trailing;
    if (near < at.r) return { side: 'r', to: near };
    if (near + layout.widths[col] > at.r + layout.rightWidth) return { side: 'r', to: near + layout.widths[col] - layout.rightWidth };
  }
  return null;
}
