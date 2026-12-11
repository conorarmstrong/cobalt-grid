import type { FilterValueOption } from '@cobalt-grid/core';

/** A set filter as the value list edits it. No filter is `null`. */
export interface SetState {
  operator: 'in' | 'notIn';
  values: unknown[];
}

/**
 * Ticks or unticks one value of a set filter, leaving the rest as they were. This is how a list
 * that is only partly shown, such as a server's answer to a search, changes a filter that also
 * names values the list does not hold. A filter that ends up naming nothing is dropped.
 */
export function toggleSetValue(existing: SetState | null, value: unknown, checked: boolean, keyOf: (v: unknown) => unknown): SetState | null {
  const k = keyOf(value);
  const has = (xs: unknown[]) => xs.some((x) => keyOf(x) === k);
  const without = (xs: unknown[]) => xs.filter((x) => keyOf(x) !== k);
  if (!existing) return checked ? null : { operator: 'notIn', values: [value] };
  if (existing.operator === 'in') {
    return { operator: 'in', values: checked ? (has(existing.values) ? existing.values : [...existing.values, value]) : without(existing.values) };
  }
  const values = checked ? without(existing.values) : has(existing.values) ? existing.values : [...existing.values, value];
  return values.length > 0 ? { operator: 'notIn', values } : null;
}

/** True for an entry that carries its own label. A plain value that happens to have `value` and `label` keys is read the same way. */
function isOption(v: unknown): v is FilterValueOption {
  return typeof v === 'object' && v !== null && !(v instanceof Date) && 'value' in v;
}

/** Splits a list given as values or `{ value, label }` entries into the values and the labels, in the order given. */
export function readValueList(list: unknown, keyOf: (v: unknown) => unknown): { values: unknown[]; labels: Map<unknown, string> } {
  const values: unknown[] = [];
  const labels = new Map<unknown, string>();
  if (!Array.isArray(list)) return { values, labels };
  for (const item of list) {
    if (isOption(item)) {
      values.push(item.value);
      if (item.label !== undefined) labels.set(keyOf(item.value), item.label);
    } else values.push(item);
  }
  return { values, labels };
}
