import { filterConditions } from './data-pipeline.js';
import type { ColumnFilter, CompoundFilter } from './types.js';

function hasRelative(f: ColumnFilter | CompoundFilter): boolean {
  if ('logic' in f) return f.conditions.some(hasRelative);
  return (filterConditions(f) ?? []).some((c) => c.operator === 'relative');
}

/**
 * The local day, as `yyyy-mm-dd`, that the filters are counting from, or '' when none of them
 * is `relative` or `options.now` fixes the moment. A filter result is only good for this day.
 */
export function relativeFilterDay(
  filters: ColumnFilter[],
  compound: CompoundFilter | null,
  options?: { now?: Date }
): string {
  if (options?.now || !(filters.some(hasRelative) || (compound && hasRelative(compound)))) return '';
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
