import type { SortModelItem } from '../types.js';

/**
 * Which gesture adds a column to a multi-column sort. `'any'` takes Shift, Ctrl or Cmd. `'always'`
 * makes every header click add to the sort, and `'never'` keeps a single sorted column.
 */
export type MultiSortKey = 'any' | 'shift' | 'ctrl' | 'always' | 'never';

/** The modifier keys of a click or key press. */
export interface SortGesture {
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/** True when the gesture adds to a multi-column sort under the rule. An unknown rule counts as `'any'`. */
export function isMultiSortGesture(rule: MultiSortKey | undefined, e: SortGesture): boolean {
  switch (rule) {
    case 'never':
      return false;
    case 'always':
      return true;
    case 'shift':
      return !!e.shiftKey;
    case 'ctrl':
      return !!(e.ctrlKey || e.metaKey);
    default:
      return !!(e.shiftKey || e.ctrlKey || e.metaKey);
  }
}

/** Keeps the newest `max` columns of a sort. A `max` that is not a whole number of 1 or more keeps all. */
export function limitSortColumns(model: SortModelItem[], max: number | undefined): SortModelItem[] {
  if (max === undefined || !Number.isFinite(max) || max < 1) return model;
  const keep = Math.floor(max);
  return model.length > keep ? model.slice(model.length - keep) : model;
}
