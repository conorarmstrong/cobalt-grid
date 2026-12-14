/** Whether a stored value counts as true, so the text "false" from a table is not true. */
export function toBoolean(value: unknown): boolean {
  return typeof value === 'string' ? /^(true|1|yes|y)$/i.test(value.trim()) : Boolean(value);
}
