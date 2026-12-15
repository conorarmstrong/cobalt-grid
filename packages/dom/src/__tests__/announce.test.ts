import { describe, expect, it } from 'vitest';
import { changeAnnouncement, selectionAnnouncement } from '../announce';

const text: Record<string, string> = {
  announceEdited: '{col} set to {value}',
  announceEmptyValue: 'empty',
  announceCellsChanged: '{n} cells changed',
  announcePasted: 'Pasted {n} cells',
  announceFilled: 'Filled {n} cells',
  announceUndone: 'Undone',
  announceRedone: 'Redone',
  announceSelection: '{n} cells selected, {rows} by {cols}',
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
