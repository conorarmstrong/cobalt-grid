import { describe, expect, it } from 'vitest';
import { afterEach, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { changeAnnouncement, selectionAnnouncement } from '../announce';
import { calendarAnnouncement, coalesced, expandAnnouncement, ganttAnnouncement, invalidAnnouncement, pageAnnouncement } from '../announce-more';

const text: Record<string, string> = {
  announceEdited: '{col} set to {value}',
  announceEmptyValue: 'empty',
  announceCellsChanged: '{n} cells changed',
  announcePasted: 'Pasted {n} cells',
  announceFilled: 'Filled {n} cells',
  announceUndone: 'Undone',
  announceRedone: 'Redone',
  announceSelection: '{n} cells selected, {rows} by {cols}',
  announceEditedInvalid: '{text}. Invalid: {message}',
  announceGroupExpanded: '{group} expanded',
  announceGroupCollapsed: '{group} collapsed',
  announceGroupExpandedCount: '{group} expanded, {n} rows',
  announcePage: 'Page {n} of {total}',
  blanks: '(Blanks)',
  ganttMoved: '{title} moved to {start} to {end}',
  ganttMovedStart: '{title} moved to {start}',
  ganttResized: '{title} now runs {start} to {end}',
  calMoved: '{title} moved to {date}',
};
const t = (key: string, vars?: Record<string, string | number>) => (text[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k]));
const columns = [
  { key: 'name', title: 'Name' },
  { key: 'pin', title: 'Pin', dataType: 'masked' as const },
];
const one = (after: unknown, colKey = 'name') => [{ rowId: 1, colKey, before: 'x', after }];

describe('changeAnnouncement', () => {
  it('says nothing for no changes', () => {
    expect(changeAnnouncement([], 'edit', columns, t)).toBeNull();
  });
  it('names the column and the value of one edit', () => {
    expect(changeAnnouncement(one('Ann'), 'edit', columns, t)).toBe('Name set to Ann');
  });
  it('says empty for an empty value and cuts a long one to 60 characters', () => {
    expect(changeAnnouncement(one(''), 'edit', columns, t)).toBe('Name set to empty');
    expect(changeAnnouncement(one(null), 'edit', columns, t)).toBe('Name set to empty');
    expect(changeAnnouncement(one('a'.repeat(70)), 'edit', columns, t)).toBe(`Name set to ${'a'.repeat(60)}...`);
  });
  it('never says a masked value', () => {
    expect(changeAnnouncement(one('1234', 'pin'), 'edit', columns, t)).toBe('Pin set to ');
  });
  it('says how many for several, a paste or a fill, and says undo and redo', () => {
    const two = [...one('a'), ...one('b')];
    expect(changeAnnouncement(two, 'edit', columns, t)).toBe('2 cells changed');
    expect(changeAnnouncement(two, 'paste', columns, t)).toBe('Pasted 2 cells');
    expect(changeAnnouncement(two, 'fill', columns, t)).toBe('Filled 2 cells');
    expect(changeAnnouncement(two, 'undo', columns, t)).toBe('Undone');
    expect(changeAnnouncement(two, 'redo', columns, t)).toBe('Redone');
  });
});

describe('selectionAnnouncement', () => {
  const range = (r0: number, c0: number, r1: number, c1: number) => ({ start: { rowIndex: r0, colIndex: c0 }, end: { rowIndex: r1, colIndex: c1 } });
  it('says the size of a range, whichever way it was dragged', () => {
    expect(selectionAnnouncement([range(0, 0, 1, 2)], t)).toBe('6 cells selected, 2 by 3');
    expect(selectionAnnouncement([range(3, 3, 1, 2)], t)).toBe('6 cells selected, 3 by 2');
  });
  it('says nothing for one cell, no range or several ranges', () => {
    expect(selectionAnnouncement([range(1, 1, 1, 1)], t)).toBeNull();
    expect(selectionAnnouncement([], t)).toBeNull();
    expect(selectionAnnouncement([range(0, 0, 1, 1), range(3, 3, 4, 4)], t)).toBeNull();
  });
});

describe('an edit that was kept but is invalid', () => {
  const errors = { '1::name': { valid: false, message: 'must be 0 or more', severity: 'error' as const }, '1::pin': { valid: false, message: 'odd', severity: 'warning' as const } };
  const say = (changes: ReturnType<typeof one>, source: 'edit' | 'undo' | 'paste' = 'edit', colKey = 'name') =>
    invalidAnnouncement(changeAnnouncement(changes, source, columns, t) ?? '', changes, source, errors, t) || colKey;
  it('says the message after the text of the edit', () => {
    expect(say(one('-5'))).toBe('Name set to -5. Invalid: must be 0 or more');
  });
  it('says the text as it is for a valid cell, a warning, several cells, a paste or an undo', () => {
    expect(say(one('x', 'pin'))).toBe('Pin set to ');
    expect(say([...one('a'), ...one('b')])).toBe('2 cells changed');
    expect(say(one('-5'), 'paste')).toBe('Pasted 1 cells');
    expect(say(one('-5'), 'undo')).toBe('Undone');
    expect(invalidAnnouncement('Name set to 2', [{ rowId: 2, colKey: 'name', before: 1, after: 2 }], 'edit', errors, t)).toBe('Name set to 2');
  });
});

describe('expandAnnouncement', () => {
  const group = { id: 'g', kind: 'group', data: {}, groupField: 'region', groupValue: 'Europe', groupChildCount: 12 } as unknown as GridRow<Record<string, unknown>>;
  const cols = [{ key: 'region', title: 'Region' }, { key: 'name', title: 'Name' }];
  it('says the column, the value and the row count of a group that opens', () => {
    expect(expandAnnouncement(group, true, cols, t)).toBe('Region Europe expanded, 12 rows');
    expect(expandAnnouncement(group, false, cols, t)).toBe('Region Europe collapsed');
  });
  it('says blanks for an empty value', () => {
    expect(expandAnnouncement({ ...group, groupValue: '' } as typeof group, false, cols, t)).toBe('Region (Blanks) collapsed');
  });
  it('names a tree or detail row by its first column', () => {
    const row = { id: 7, kind: 'data', data: { region: 'Asia', name: 'x' } } as unknown as GridRow<Record<string, unknown>>;
    expect(expandAnnouncement(row, true, cols, t)).toBe('Asia expanded');
    expect(expandAnnouncement(row, false, cols, t)).toBe('Asia collapsed');
  });
});

describe('pageAnnouncement', () => {
  it('counts pages from one, and has at least one page', () => {
    expect(pageAnnouncement(1, 14, t)).toBe('Page 2 of 14');
    expect(pageAnnouncement(0, 0, t)).toBe('Page 1 of 1');
  });
  it('writes the numbers as the locale does', () => {
    expect(pageAnnouncement(1, 1200, t, 'de-DE')).toBe('Page 2 of 1.200');
  });
});

describe('ganttAnnouncement', () => {
  it('says a move with the dates in the language of the grid', () => {
    expect(ganttAnnouncement('moved', 'Design', '2026-12-08', '2026-12-12', 'en-GB', t)).toBe('Design moved to 8 December to 12 December');
    expect(ganttAnnouncement('moved', 'Design', '2026-12-08', '2026-12-12', 'de-DE', t)).toBe('Design moved to 8. Dezember to 12. Dezember');
  });
  it('says one date for a milestone or a task with no end', () => {
    expect(ganttAnnouncement('moved', 'Ship', '2026-12-08', '2026-12-08', 'en-GB', t)).toBe('Ship moved to 8 December');
    expect(ganttAnnouncement('moved', 'Ship', '2026-12-08', undefined, 'en-GB', t)).toBe('Ship moved to 8 December');
  });
  it('says a resize and writes the time of a task that has one', () => {
    expect(ganttAnnouncement('resized', 'Design', '2026-12-08T09:30', '2026-12-12T17:00', 'en-GB', t)).toMatch(/^Design now runs 8 December.*0?9:30 to 12 December.*17:00$/);
  });
});

describe('calendarAnnouncement', () => {
  it('says the event and its new date', () => {
    expect(calendarAnnouncement('Standup', '8 December 2026', t)).toBe('Standup moved to 8 December 2026');
  });
});

describe('coalesced', () => {
  afterEach(() => vi.useRealTimers());
  it('says only the last text of a run, after the pause', () => {
    vi.useFakeTimers();
    const say = vi.fn();
    const slow = coalesced(say, 100);
    slow('a');
    vi.advanceTimersByTime(50);
    slow('b');
    vi.advanceTimersByTime(99);
    expect(say).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(say).toHaveBeenCalledOnce();
    expect(say).toHaveBeenCalledWith('b');
  });
  it('says nothing when cancelled', () => {
    vi.useFakeTimers();
    const say = vi.fn();
    const slow = coalesced(say, 100);
    slow('a');
    slow.cancel();
    vi.advanceTimersByTime(500);
    expect(say).not.toHaveBeenCalled();
  });
});
