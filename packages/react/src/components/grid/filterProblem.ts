import type { ColumnDef, ColumnFilter, FilterProblem } from '@cobalt-grid/core';
import { validateFilter } from '@cobalt-grid/core';
import type { LocaleKey, Translate } from './locale.js';

const KEYS: Record<FilterProblem, LocaleKey> = {
  unknownColumn: 'filterProblemUnknownColumn',
  unknownOperator: 'filterProblemUnknownOperator',
  invalidRegex: 'filterProblemInvalidRegex',
  regexTooLong: 'filterProblemRegexTooLong',
  regexUnsafe: 'filterProblemRegexUnsafe',
  unreadableBetween: 'filterProblemUnreadableBetween',
  unknownRelativeDate: 'filterProblemUnknownRelative',
};

/** The message for why a filter does nothing useful, in the grid language, or null when it is fine. */
export function filterProblemText<T>(
  filter: ColumnFilter | null | undefined,
  columns: ReadonlyArray<ColumnDef<T>>,
  t: Translate
): string | null {
  const reason = filter ? validateFilter(filter, columns) : null;
  return reason ? t(KEYS[reason]) : null;
}
