import { useState } from 'react';

/**
 * `useValueState` for the lazy parts and `Tree`. A module the first load also imports would be pulled out of it
 * into a chunk of its own, so these keep their own copy. The rule is the same: a value alone is applied on mount and
 * again when it changes, with `controlled` it is what shows.
 */
export function useValueStateLazy<V>(
  value: V | undefined,
  fallback: V,
  controlled: boolean,
  equal: (a: V, b: V) => boolean = Object.is
): [V, (next: V) => void] {
  const [own, setOwn] = useState<V>(value === undefined ? fallback : value);
  const [seen, setSeen] = useState<V | undefined>(value);
  if (value === undefined) {
    if (seen !== undefined) setSeen(undefined);
  } else if (seen === undefined || !equal(value, seen)) {
    setSeen(value);
    setOwn(value);
  }
  return [controlled && value !== undefined ? value : own, setOwn];
}

/** Two lists of strings with the same items in the same order */
export const sameStrings = (a: string[], b: string[]): boolean => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));
