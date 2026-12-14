// Apart from `dates.ts` because the bundler chunks by file, and only the filters and the sheet cells read a locale's date order.
/** Numeric dates are read day first in this locale. */
export function isDayFirst(locale: string | undefined): boolean {
  if (!locale) return false;
  try {
    const parts = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(0);
    return parts.findIndex((p) => p.type === 'day') < parts.findIndex((p) => p.type === 'month');
  } catch {
    return false;
  }
}
