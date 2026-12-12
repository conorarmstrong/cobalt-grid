/** Throws a TypeError naming the call to make when an options argument is given but is not an object, such as a positional argument of an older signature. */
export function assertOptionsObject(value: unknown, call: string): void {
  if (value === undefined) return;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`Expected an options object but got ${Array.isArray(value) ? 'an array' : value === null ? 'null' : typeof value}. Use ${call}`);
  }
}
