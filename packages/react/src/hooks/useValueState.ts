import { useState } from 'react';

/**
 * State that follows a value prop. With a value and no callback, the value is applied on
 * mount and again whenever it changes, and between changes the state is the component's own.
 * With `controlled` set, the value is what shows.
 */
export function useValueState<V>(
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
