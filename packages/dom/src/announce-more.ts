import { formatCellValue, getCellValue } from '@cobalt-grid/core';
import { validationCellKey } from '@cobalt-grid/core';
import type { CellChangeSource, CellMutation, ColumnDef, GridRow, ValidationResult } from '@cobalt-grid/core';

// The wording of what the grid says when a row opens or closes, a page turns, a task bar moves or a calendar event moves. These are
// said by parts that load when first used, so they are apart from `announce.ts`, which the first load reads.

type MoreKey =
  | 'announceEditedInvalid'
  | 'announceGroupExpanded'
  | 'announceGroupCollapsed'
  | 'announceGroupExpandedCount'
  | 'blanks'
  | 'ganttMoved'
  | 'ganttMovedStart'
  | 'ganttResized'
  | 'calMoved';
type Say = (key: MoreKey, vars?: Record<string, string | number>) => string;

/**
 * What to say when a group, tree or detail row opens or closes, `expanded` being the new state. A group says its column, its value and,
 * when it opens, how many rows are under it. Any other row is named by the text of its first column.
 */
export function expandAnnouncement<T>(row: GridRow<T>, expanded: boolean, columns: readonly ColumnDef<T>[], t: Say): string {
  let name: string;
  let count: number | undefined;
  if (row.kind === 'group' && row.total === undefined) {
    const value = row.groupValue === null || row.groupValue === undefined || row.groupValue === '' ? t('blanks') : String(row.groupValue);
    const title = row.groupField ? (columns.find((c) => c.key === row.groupField)?.title ?? row.groupField) : '';
    name = title ? `${title} ${value}` : value;
    count = row.groupChildCount;
  } else {
    const col = columns[0];
    name = col ? formatCellValue(getCellValue(row, col), row, col) : String(row.id);
  }
  if (!expanded) return t('announceGroupCollapsed', { group: name });
  return count === undefined ? t('announceGroupExpanded', { group: name }) : t('announceGroupExpandedCount', { group: name, n: count });
}

/** What to say for a change of page, with the numbers as the locale writes them */
export function pageAnnouncement(pageIndex: number, pageCount: number, t: (key: 'announcePage', vars: Record<string, string | number>) => string, locale?: string): string {
  return t('announcePage', { n: (pageIndex + 1).toLocaleString(locale), total: Math.max(1, pageCount).toLocaleString(locale) });
}

/** A date or date and time as a task has it, `2026-12-08` or `2026-12-08T09:30`, in the language of the grid and with no time zone moved */
function taskDate(text: string, locale: string): string {
  const d = new Date(text.length > 10 ? `${text}Z` : `${text}T00:00:00Z`);
  const time = text.length > 10 ? ({ hour: 'numeric', minute: '2-digit' } as const) : {};
  return Number.isNaN(d.getTime()) ? text : d.toLocaleString(locale, { day: 'numeric', month: 'long', timeZone: 'UTC', ...time });
}

/** What to say when a task bar was moved or had an edge changed, with the dates it now has. `locale` is one `Intl` accepts. */
export function ganttAnnouncement(kind: 'moved' | 'resized', title: string, start: string, end: string | undefined, locale: string, t: Say): string {
  const vars = { title, start: taskDate(start, locale), end: end ? taskDate(end, locale) : '' };
  if (kind === 'resized') return t('ganttResized', vars);
  return end && end !== start ? t('ganttMoved', vars) : t('ganttMovedStart', vars);
}

/** What to say when a calendar event moved to `date`, already written for the reader */
export function calendarAnnouncement(title: string, date: string, t: Say): string {
  return t('calMoved', { title, date });
}

/** Says text after it has held still for `delay` milliseconds, so keys pressed in a row say only the last. `cancel` drops what waits. */
export function coalesced(say: (text: string) => void, delay = 250): { (text: string): void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = (text: string) => {
    clearTimeout(timer);
    timer = setTimeout(() => say(text), delay);
  };
  run.cancel = () => clearTimeout(timer);
  return run;
}

/**
 * What an edit that was kept but is invalid says: the text of the edit, then the message of the error it left on its cell. Any other
 * change, a warning, or a cell with no error says `text` as it is. A warning is not an error.
 */
export function invalidAnnouncement(
  text: string,
  changes: readonly CellMutation[],
  source: CellChangeSource,
  errors: Readonly<Record<string, ValidationResult>>,
  t: Say
): string {
  if (changes.length !== 1 || source === 'undo' || source === 'redo' || source === 'paste' || source === 'fill') return text;
  const found = errors[validationCellKey(changes[0].rowId, changes[0].colKey)];
  const message = found && !found.valid && found.severity !== 'warning' ? found.message : undefined;
  return message ? t('announceEditedInvalid', { text, message }) : text;
}
