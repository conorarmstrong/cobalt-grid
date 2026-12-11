/** Number formatting and parsing by locale. Formatters are slow to make, so they are kept. */

/** Without the members that are undefined, so they do not hide a default. */
function defined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${options.style ?? ''}|${options.currency ?? ''}|${options.minimumFractionDigits ?? ''}|${options.maximumFractionDigits ?? ''}`;
  let f = formatters.get(key);
  if (f) return f;
  try {
    f = new Intl.NumberFormat(locale, options);
  } catch {
    // An unknown locale or currency code must not stop the grid drawing
    const { style, currency, ...rest } = options;
    void currency;
    f = new Intl.NumberFormat('en-US', style === 'percent' ? options : { minimumFractionDigits: 2, maximumFractionDigits: 2, ...defined(rest) });
  }
  if (formatters.size >= 500) formatters.clear();
  formatters.set(key, f);
  return f;
}

export function formatNumber(n: number, locale: string | undefined, options: Intl.NumberFormatOptions): string {
  return formatter(locale ?? 'en-US', options).format(n);
}

const dateFormatters = new Map<string, Intl.DateTimeFormat | null>();

/** A `yyyy-mm-dd` date in the short form of a locale. */
export function formatISODate(iso: string, locale: string): string {
  let f = dateFormatters.get(locale);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
    } catch {
      f = null;
    }
    dateFormatters.set(locale, f);
  }
  return f ? f.format(new Date(`${iso}T00:00:00Z`)) : iso;
}

const currencyDigits = new Map<string, number>();

/** How many decimals a currency has. Two when the code is not known. */
export function currencyDecimals(currency: string): number {
  // Asked for every cell of an export, and `resolvedOptions` is slow
  let digits = currencyDigits.get(currency);
  if (digits === undefined) {
    const o = formatter('en-US', { style: 'currency', currency }).resolvedOptions();
    digits = o.style === 'currency' ? (o.maximumFractionDigits ?? 2) : 2;
    if (currencyDigits.size >= 500) currencyDigits.clear();
    currencyDigits.set(currency, digits);
  }
  return digits;
}

/** The character a locale puts before the fraction, `.` or `,` in most. */
export function decimalSeparator(locale: string): string {
  return formatter(locale, {}).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';
}

/** Number text as a locale writes it, in the form `Number` reads. Text that is not a number comes back as it was. */
export function normalizeNumberText(text: string, locale: string | undefined): string {
  if (!locale || decimalSeparator(locale) !== ',') return text;
  // "1234.5" cannot be thousands, so it is a plain number and not "12345"
  if (!text.includes(',') && /\./.test(text) && !/^\D*\d{1,3}(?:\.\d{3})+\D*$/.test(text)) return text;
  return text.replace(/[.'’]/g, '').replace(',', '.');
}

/** A number as the user edits or copies it: no grouping, with the locale's decimal separator. */
export function numberToEditText(n: number, locale: string | undefined): string {
  const s = String(n);
  return locale && decimalSeparator(locale) === ',' ? s.replace('.', ',') : s;
}
