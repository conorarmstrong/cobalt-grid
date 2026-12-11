import { useState } from 'react';
import type React from 'react';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';

/** The height settings of the header rows. A number is in pixels. */
export interface HeaderSizeOptions {
  headerHeight?: number | 'auto';
  groupHeaderHeight?: number;
  floatingFilterHeight?: number;
}

const px = (n: number | undefined): string | undefined => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? `${Math.round(n)}px` : undefined);

/**
 * Inline custom properties for the header element. The CSS reads `--cg-header-height`,
 * `--cg-group-header-height` and `--cg-filter-row-height`. Undefined when none is set, so the theme's height stays.
 */
export function headerSizeStyle(o: HeaderSizeOptions, measured?: number): React.CSSProperties | undefined {
  const header = px(o.headerHeight === 'auto' ? measured : o.headerHeight);
  const group = px(o.groupHeaderHeight);
  const filter = px(o.floatingFilterHeight);
  if (!header && !group && !filter) return undefined;
  const style: Record<string, string> = {};
  if (header) style['--cg-header-height'] = header;
  if (group) style['--cg-group-header-height'] = group;
  if (filter) style['--cg-filter-row-height'] = filter;
  return style as React.CSSProperties;
}

/** Vertical room around a header label, in pixels: the most the label can need beyond its own height */
const LABEL_PAD = 14;
/** Room kept beside a label for the sort mark and the menu button, in pixels */
const LABEL_SIDE = 58;

interface Measurable {
  key: string;
  title: string;
  wrapHeader?: boolean;
  headerOrientation?: 'horizontal' | 'vertical';
}

/**
 * The height the header row needs for its wrapped or vertical labels, measured on hidden copies
 * of the cells so the result does not depend on which columns are drawn. Undefined when no label
 * needs more than the row's own height, or when `enabled` is false.
 */
export function useAutoHeaderHeight(
  enabled: boolean,
  headerRef: React.RefObject<HTMLElement | null>,
  columns: ReadonlyArray<Measurable>,
  widths: ReadonlyArray<number>
): number | undefined {
  const [height, setHeight] = useState<number | undefined>(undefined);
  const key = enabled
    ? columns.map((c, i) => (c.wrapHeader || c.headerOrientation === 'vertical' ? `${c.key}\u0001${c.title}\u0001${c.headerOrientation ?? ''}\u0001${c.wrapHeader ? 1 : 0}\u0001${widths[i]}` : '')).join('|')
    : '';
  useIsomorphicLayoutEffect(() => {
    const header = headerRef.current;
    if (!enabled || !header || !key.replace(/\|/g, '')) {
      setHeight(undefined);
      return;
    }
    const measure = () => {
      let need = 0;
      const probe = header.ownerDocument.createElement('div');
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;inset-inline-start:0;top:0;height:auto';
      header.appendChild(probe);
      try {
        columns.forEach((c, i) => {
          const vertical = c.headerOrientation === 'vertical';
          if (!c.wrapHeader && !vertical) return;
          const cell = header.ownerDocument.createElement('div');
          cell.className = `cg-header-cell${vertical ? ' cg-header-vertical' : ''}`;
          cell.style.cssText = `position:static;height:auto;width:${widths[i]}px;padding-inline-end:${LABEL_SIDE}px`;
          const label = header.ownerDocument.createElement('span');
          label.className = `cg-header-label${c.wrapHeader ? ' cg-header-wrap' : ''}`;
          label.textContent = c.title;
          cell.appendChild(label);
          probe.appendChild(cell);
          need = Math.max(need, label.getBoundingClientRect().height + LABEL_PAD);
        });
      } finally {
        header.removeChild(probe);
      }
      const theme = parseFloat(getComputedStyle(header.parentElement ?? header).getPropertyValue('--cg-header-height'));
      const next = need > (Number.isFinite(theme) ? theme : 0) ? Math.ceil(need) : undefined;
      setHeight((prev) => (prev === next ? prev : next));
    };
    measure();
    // The label's font may arrive after the first paint
    const fonts = (header.ownerDocument as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
    let live = true;
    void fonts?.ready?.then(() => {
      if (live) measure();
    });
    return () => {
      live = false;
    };
    // `key` stands for the columns and their widths
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, headerRef, key]);
  return height;
}
