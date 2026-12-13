import { useState } from 'react';
import type React from 'react';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import { columnsPart } from '../lazyParts.js';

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

interface Measurable {
  key: string;
  title: string;
  wrapHeader?: boolean;
  headerOrientation?: 'horizontal' | 'vertical';
}

/**
 * The height the header row needs for its wrapped or vertical labels. Undefined when no label needs
 * more than the row's own height, or when `enabled` is false. The measuring code loads when first needed.
 */
export function useAutoHeaderHeight(
  enabled: boolean,
  headerRef: React.RefObject<HTMLElement | null>,
  columns: ReadonlyArray<Measurable>,
  widths: ReadonlyArray<number>,
  /** Changes when the live view replaces the static markup, which is a new header element */
  live?: unknown
): number | undefined {
  const [height, setHeight] = useState<number | undefined>(undefined);
  useIsomorphicLayoutEffect(() => {
    const header = headerRef.current;
    if (!enabled || !header) {
      setHeight(undefined);
      return;
    }
    let live = true;
    const measure = (m: { measureHeaderHeight: (h: HTMLElement, c: ReadonlyArray<Measurable>, w: ReadonlyArray<number>) => number | undefined }) => {
      if (!live) return;
      const next = m.measureHeaderHeight(header, columns, widths);
      setHeight((prev) => (prev === next ? prev : next));
    };
    void columnsPart.load().then((m) => {
      measure(m);
      // The label's font may arrive after the first paint
      const fonts = (header.ownerDocument as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
      void fonts?.ready?.then(() => measure(m));
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [enabled, headerRef, columns, widths, live]);
  return height;
}
