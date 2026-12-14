import { isRichType, objectText, readBigInt, readDateTime, readTime } from './rich-types.js';
import { tagsText } from './cell-content.js';
import { compareNumericValues } from './filter-match.js';
import { getCellValue, isDefaultCollation, naturalCollator, NATURAL_COLLATOR } from './data-pipeline.js';
import type { AlphanumericRankPart, SortTypeLookup } from './internal/sort-types.js';
import type { LazyPart } from './internal/lazy-parts.js';
import type { ColumnDef, GridRow, SortModelItem } from './types.js';

/**
 * What a sort compares for a value of one of these types: milliseconds for a datetime, seconds for
 * a time, a `bigint`, or JSON text for an object. Null when the value is empty or unreadable, so
 * it sorts with the empty cells. Undefined for other types, which sort as they always did.
 */
function richSortValue<T>(col: ColumnDef<T>, value: unknown): number | bigint | string | null | undefined {
  switch (col.dataType) {
    case 'datetime':
      return readDateTime(value);
    case 'time':
      return readTime(value);
    case 'bigint':
      return readBigInt(value, col.locale);
    case 'object':
      return value === null || value === undefined || value === '' ? null : objectText(value);
    case 'tags': {
      const text = tagsText(value, col);
      return text === '' ? null : text;
    }
    default:
      return undefined;
  }
}

/**
 * Languages where plain code-point order of lower-cased letters, digits and spaces gives the
 * collator's order. A test checks each against Intl.Collator. Languages with their own letters
 * or digraphs (Danish, Estonian, Czech, Hungarian, Turkish and others) are left out.
 */
const ASCII_ORDER_LANGS: ReadonlySet<string> = new Set([
  'en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'ro', 'ca', 'ga', 'is', 'sv', 'fi', 'pl', 'sl', 'vi',
  'ja', 'zh', 'ko', 'ru', 'el', 'id', 'ms', 'sw', 'eu', 'gl', 'mt', 'af', 'lb',
]);
const PLAIN_ASCII = /^[A-Za-z0-9 ]*$/;

/** True when the ASCII key path orders strings the way the collator for this locale does. */
function asciiOrderMatches(locale: string | undefined): boolean {
  if (!locale) return true;
  if (/-u-/i.test(locale)) return false;
  return ASCII_ORDER_LANGS.has(locale.split(/[-_]/)[0].toLowerCase());
}

/**
 * Text form used to order values in columns that mix types. Everything compares
 * as natural-order text so the order is a consistent total order (comparing
 * numbers numerically but numbers against strings as text is not transitive).
 */
function textKey(v: unknown): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function defaultCompareValues(a: unknown, b: unknown, collator: Intl.Collator = NATURAL_COLLATOR): number {
  if (a === b) return 0;
  // Big integers compare exactly. A number would round them.
  if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : 1;
  return collator.compare(textKey(a), textKey(b));
}

type IndexComparator = (a: number, b: number) => number;

const NON_ASCII = /[^\x00-\x7f]/;
const DIGIT_RUN = /\d+/g;

/**
 * For all-ASCII string columns, builds case-insensitive natural-order keys
 * ("item2" before "item10") that sort correctly with plain `<`. Returns null
 * when any value is not an ASCII string, so the caller falls back to Intl.Collator.
 */
function buildAsciiNaturalKeys(values: unknown[], locale?: string): string[] | null {
  if (!asciiOrderMatches(locale)) return null;
  const keys: string[] = new Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (typeof v !== 'string' || NON_ASCII.test(v)) return null;
    if (locale && !PLAIN_ASCII.test(v)) return null;
    const lower = v.toLowerCase();
    keys[i] =
      lower.search(/\d/) === -1
        ? lower
        : lower.replace(DIGIT_RUN, (m) => {
            const digits = m.replace(/^0+(?=\d)/, '');
            // Length prefix makes longer numbers sort after shorter ones. Each '`' (96)
            // stands for 47 digits so the prefix stays below letters for any run length.
            const len = digits.length;
            return '`'.repeat(Math.floor((len - 1) / 47)) + String.fromCharCode(48 + ((len - 1) % 47) + 1) + digits;
          });
  }
  return keys;
}

/**
 * Multi-column stable sort with custom comparator and nulls placement support.
 *
 * Implementation: every sort key is reduced to a Float64Array of sortable keys
 * (numbers directly, everything else through a rank table built from the
 * distinct values), then a Uint32Array of row indices is sorted. Cell values are
 * read exactly once per row per key, and the collator runs once per distinct
 * value pair rather than once per row comparison.
 */
export function sortRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  sortModel: SortModelItem[],
  sortTypes?: SortTypeLookup<T>
): GridRow<T>[] {
  if (sortModel.length === 0 || rows.length <= 1) {
    return rows;
  }

  const columnMap = new Map<string, ColumnDef<T>>();
  for (const col of columns) {
    columnMap.set(col.key, col);
  }

  const activeSorts = sortModel
    .map((item) => ({ item, col: columnMap.get(item.colKey) }))
    .filter((entry): entry is { item: SortModelItem; col: ColumnDef<T> } => Boolean(entry.col));

  if (activeSorts.length === 0) return rows;

  const n = rows.length;
  const comparators: IndexComparator[] = [];
  const keyArrays: Float64Array[] = [];
  let allKeyed = true;

  for (const { item, col } of activeSorts) {
    const dir = item.direction === 'asc' ? 1 : -1;
    const nullKey = item.nullsPosition === 'first' ? -Infinity : Infinity;
    const vals: unknown[] = new Array(n);
    let numericOnly = true;

    const typed = col.comparator ? null : (col.sortType && sortTypes?.(col.sortType)) || null;
    // The built-in alphanumeric order is ranked over the distinct values once its part has loaded. Until then it compares pairs.
    const rankPart = (typed as { rankPart?: LazyPart<AlphanumericRankPart> } | null)?.rankPart;
    rankPart?.request();
    const ranker = rankPart?.get()?.alphanumericRanks;
    const comparator = col.comparator ?? (ranker ? null : typed);
    const rich = !comparator && !ranker && isRichType(col.dataType);
    const abs = col.sortByAbs && !comparator && !ranker;
    for (let i = 0; i < n; i++) {
      let v = rich ? richSortValue(col, getCellValue(rows[i], col)) : getCellValue(rows[i], col);
      if (abs && typeof v === 'number') v = Math.abs(v);
      else if (abs && typeof v === 'bigint') v = v < 0n ? -v : v;
      vals[i] = v;
      if (v === null || v === undefined || v === '') continue;
      const t = typeof v;
      if (t !== 'number' && t !== 'boolean' && !(v instanceof Date)) numericOnly = false;
    }
    if (ranker) numericOnly = false;

    if (comparator) {
      const custom = comparator;
      const nullsFirst = item.nullsPosition === 'first';
      allKeyed = false;
      comparators.push((a, b) => {
        const va = vals[a];
        const vb = vals[b];
        const na = va === null || va === undefined || va === '';
        const nb = vb === null || vb === undefined || vb === '';
        if (na || nb) {
          if (na && nb) return 0;
          return na === nullsFirst ? -1 : 1;
        }
        return dir * custom(va, vb, rows[a], rows[b]);
      });
      continue;
    }

    const keys = new Float64Array(n);
    if (numericOnly) {
      for (let i = 0; i < n; i++) {
        const v = vals[i];
        if (v === null || v === undefined || v === '') {
          keys[i] = nullKey;
        } else if (typeof v === 'number') {
          keys[i] = v !== v ? nullKey : dir * v;
        } else if (v instanceof Date) {
          const time = v.getTime();
          keys[i] = time !== time ? nullKey : dir * time;
        } else {
          keys[i] = v ? dir : 0;
        }
      }
    } else {
      // Rank path: collate each distinct value once
      const slotOf = new Map<unknown, number>();
      const reps: unknown[] = [];
      const slots = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        const v = vals[i];
        if (
          v === null ||
          v === undefined ||
          v === '' ||
          (!ranker && typeof v === 'number' && v !== v) ||
          (v instanceof Date && !ranker && v.getTime() !== v.getTime())
        ) {
          slots[i] = -1;
          continue;
        }
        const k = typeof v === 'object' ? (ranker && v instanceof Date ? String(v.getTime()) : textKey(v)) : v;
        let slot = slotOf.get(k);
        if (slot === undefined) {
          slot = reps.length;
          slotOf.set(k, slot);
          reps.push(v);
        }
        slots[i] = slot;
      }
      const order = reps.map((_, i) => i);
      const rankOfSlot = new Float64Array(reps.length);
      const allBigOrNum =
        reps.length > 0 &&
        reps.every((v) => typeof v === 'bigint' || typeof v === 'number') &&
        reps.some((v) => typeof v === 'bigint');
      const asciiKeys =
        !ranker && !allBigOrNum && isDefaultCollation(col.sortCollation)
          ? buildAsciiNaturalKeys(reps, col.locale)
          : null;
      let rank = 0;
      if (ranker) {
        rankOfSlot.set(ranker(reps));
      } else if (allBigOrNum) {
        order.sort((a, b) => compareNumericValues(reps[a] as bigint | number, reps[b] as bigint | number) ?? 0);
        for (let i = 0; i < order.length; i++) {
          if (i > 0 && compareNumericValues(reps[order[i - 1]] as bigint | number, reps[order[i]] as bigint | number) !== 0) rank++;
          rankOfSlot[order[i]] = rank;
        }
      } else if (asciiKeys) {
        // Plain string comparison on precomputed natural keys: far cheaper than a collator
        order.sort((a, b) => (asciiKeys[a] < asciiKeys[b] ? -1 : asciiKeys[a] > asciiKeys[b] ? 1 : 0));
        for (let i = 0; i < order.length; i++) {
          if (i > 0 && asciiKeys[order[i - 1]] !== asciiKeys[order[i]]) rank++;
          rankOfSlot[order[i]] = rank;
        }
      } else {
        const collator = naturalCollator(col.locale, col.sortCollation);
        order.sort((a, b) => defaultCompareValues(reps[a], reps[b], collator));
        for (let i = 0; i < order.length; i++) {
          if (i > 0 && defaultCompareValues(reps[order[i - 1]], reps[order[i]], collator) !== 0) rank++;
          rankOfSlot[order[i]] = rank;
        }
      }
      for (let i = 0; i < n; i++) {
        keys[i] = slots[i] === -1 ? nullKey : dir * rankOfSlot[slots[i]];
      }
    }
    keyArrays.push(keys);
    comparators.push((a, b) => {
      const d = keys[a] - keys[b];
      return d === d ? d : 0; // Infinity - Infinity (two nulls) is NaN
    });
  }

  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;

  if (allKeyed && keyArrays.length === 1) {
    const k0 = keyArrays[0];
    idx.sort((a, b) => {
      const d = k0[a] - k0[b];
      return d ? d : a - b;
    });
  } else if (allKeyed && keyArrays.length === 2) {
    const k0 = keyArrays[0];
    const k1 = keyArrays[1];
    idx.sort((a, b) => {
      const d = k0[a] - k0[b];
      if (d) return d;
      const e = k1[a] - k1[b];
      return e ? e : a - b;
    });
  } else {
    const count = comparators.length;
    idx.sort((a, b) => {
      for (let c = 0; c < count; c++) {
        const d = comparators[c](a, b);
        if (d) return d;
      }
      return a - b;
    });
  }

  const sorted: GridRow<T>[] = new Array(n);
  for (let i = 0; i < n; i++) sorted[i] = rows[idx[i]];
  return sorted;
}
