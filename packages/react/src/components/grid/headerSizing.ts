import type React from 'react';

/** The height settings of the header rows. A number is in pixels. */
export interface HeaderSizeOptions {
  headerHeight?: number;
  groupHeaderHeight?: number;
  floatingFilterHeight?: number;
}

const px = (n: number | undefined): string | undefined => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? `${Math.round(n)}px` : undefined);

/**
 * Inline custom properties for the header element. The CSS reads `--cg-header-height`,
 * `--cg-group-header-height` and `--cg-filter-row-height`. Undefined when none is set, so the theme's height stays.
 */
export function headerSizeStyle(o: HeaderSizeOptions): React.CSSProperties | undefined {
  const header = px(o.headerHeight);
  const group = px(o.groupHeaderHeight);
  const filter = px(o.floatingFilterHeight);
  if (!header && !group && !filter) return undefined;
  const style: Record<string, string> = {};
  if (header) style['--cg-header-height'] = header;
  if (group) style['--cg-group-header-height'] = group;
  if (filter) style['--cg-filter-row-height'] = filter;
  return style as React.CSSProperties;
}
