// Apart from `number-format.ts`, which the first load uses, so it leaves this out.
import { formatter } from './number-format.js';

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
