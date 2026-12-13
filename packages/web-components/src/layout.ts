export type { RowScale } from '@cobalt-grid/dom/layout';
export { toLogicalScrollLeft, toNativeScrollLeft } from '@cobalt-grid/core/internal';

/** A viewport is never measured larger than this, so a missing height cannot render every row. */
export const MAX_VIEWPORT_PX = 8192;

export interface Rect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

// ==================== Right-to-left ====================
export type GridDirection = 'ltr' | 'rtl';

/** Resolves a `dir` value against the direction found in the surroundings. */
export function resolveDirection(value: string | null | undefined, inherited: string | null | undefined): GridDirection {
  if (value === 'rtl' || value === 'ltr') return value;
  return inherited === 'rtl' ? 'rtl' : 'ltr';
}
