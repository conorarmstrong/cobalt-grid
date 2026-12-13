/** A reactive object, so a test can change the props of a mounted component. */
export function reactive<T extends object>(value: T): T {
  const state = $state(value);
  return state;
}
