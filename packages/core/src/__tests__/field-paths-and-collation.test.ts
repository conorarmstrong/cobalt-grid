import { describe, expect, it } from 'vitest';
import { getCellValue, naturalCollator } from '../data-pipeline.js';
import { filterRows } from '../filter-apply.js';
import { sortRows } from '../sort-rows.js';
import { fieldPathsOverlap, getFieldValue, parseFieldPath, setFieldValue } from '../field-path.js';
import { GridEngine } from '../grid-engine.js';
import { resolveColumns } from '../column-defaults.js';
import type { ColumnDef, GridRow, SortCollationOptions } from '../types.js';

type Rec = Record<string, unknown>;

describe('7.212 bracket array index field paths', () => {
  describe('parseFieldPath', () => {
    it('parses plain, dotted, and bracket-indexed paths', () => {
      expect(parseFieldPath('title')).toEqual(['title']);
      expect(parseFieldPath('address.city')).toEqual(['address', 'city']);
      expect(parseFieldPath('albums[0].title')).toEqual(['albums', 0, 'title']);
      expect(parseFieldPath('matrix[1][2]')).toEqual(['matrix', 1, 2]);
      expect(parseFieldPath('items[0]')).toEqual(['items', 0]);
      expect(parseFieldPath('[0]')).toEqual([0]);
      expect(parseFieldPath('[0].title')).toEqual([0, 'title']);
      expect(parseFieldPath('a.b[0].c[12].d')).toEqual(['a', 'b', 0, 'c', 12, 'd']);
    });

    it('returns null for malformed bracket paths', () => {
      for (const bad of [
        'albums[]',
        'albums[-1]',
        'albums[abc]',
        'albums[0',
        'albums[0]title',
        'albums[0].',
        'albums.[0]',
        'a]b[0]',
        '.albums[0]',
      ]) {
        expect(parseFieldPath(bad), bad).toBeNull();
      }
    });

    it('caches parsed path segments', () => {
      const a = parseFieldPath('albums[0].tracks[2].name');
      const b = parseFieldPath('albums[0].tracks[2].name');
      expect(a).toBe(b);
    });
  });

  describe('getFieldValue / getCellValue', () => {
    const row: GridRow<Rec> = {
      id: '1',
      data: {
        name: 'Artist',
        albums: [
          { title: 'First', year: 2020, tracks: ['Intro', 'Main'] },
          { title: 'Second', year: 2022, tracks: [] },
        ],
        matrix: [
          [1, 2, 3],
          [4, 5, 6],
        ],
        items: ['alpha', 'beta'],
        nul: null,
        text: 'hello',
        'albums[0].title': 'literal-wins',
      },
    };

    const col = (key: string, field?: string): ColumnDef<Rec> => ({
      key,
      title: key,
      ...(field ? { field } : {}),
    });

    it('reads nested array elements, matrices, and mixed paths', () => {
      const cleanRow: GridRow<Rec> = {
        id: '2',
        data: {
          albums: row.data.albums,
          matrix: row.data.matrix,
          items: row.data.items,
          nul: null,
          text: 'hello',
        },
      };
      expect(getCellValue(cleanRow, col('a0', 'albums[0].title'))).toBe('First');
      expect(getCellValue(cleanRow, col('a1', 'albums[1].year'))).toBe(2022);
      expect(getCellValue(cleanRow, col('t1', 'albums[0].tracks[1]'))).toBe('Main');
      expect(getCellValue(cleanRow, col('m', 'matrix[1][2]'))).toBe(6);
      expect(getCellValue(cleanRow, col('i0', 'items[0]'))).toBe('alpha');
      expect(getCellValue(cleanRow, col('items[1]'))).toBe('beta');
    });

    it('reads root-indexed paths when data is an array', () => {
      expect(getFieldValue([{ title: 'Zero' }, { title: 'One' }], '[1].title')).toBe('One');
      expect(getFieldValue(['x', 'y'], '[0]')).toBe('x');
    });

    it('prefers literal keys over nested paths and valueGetter over field', () => {
      expect(getCellValue(row, col('lit', 'albums[0].title'))).toBe('literal-wins');
      expect(
        getCellValue(row, {
          key: 'g',
          title: 'G',
          field: 'albums[0].title',
          valueGetter: () => 'from-getter',
        })
      ).toBe('from-getter');
    });

    it('returns undefined cleanly for out-of-bounds, null, primitive, or malformed paths', () => {
      expect(getFieldValue(row.data, 'albums[99].title')).toBeUndefined();
      expect(getFieldValue(row.data, 'albums[1].tracks[0]')).toBeUndefined();
      expect(getFieldValue(row.data, 'nul[0].x')).toBeUndefined();
      expect(getFieldValue(row.data, 'text[0]')).toBeUndefined();
      expect(getFieldValue(row.data, 'albums[bad].title')).toBeUndefined();
      expect(getFieldValue(null, 'albums[0].title')).toBeUndefined();
    });
  });

  describe('setFieldValue', () => {
    it('immutably updates nested objects inside arrays and preserves siblings', () => {
      const orig = {
        name: 'Miles',
        albums: [
          { title: 'Kind of Blue', year: 1959 },
          { title: 'Bitches Brew', year: 1970 },
        ],
      };
      const next = setFieldValue(orig, 'albums[0].title', 'Sketches of Spain');
      expect(next).not.toBe(orig);
      expect(Array.isArray(next.albums)).toBe(true);
      expect(next.albums).not.toBe(orig.albums);
      expect(next.albums[0]).toEqual({ title: 'Sketches of Spain', year: 1959 });
      expect(next.albums[1]).toBe(orig.albums[1]);
      expect(orig.albums[0].title).toBe('Kind of Blue');
    });

    it('immutably updates multi-dimensional arrays', () => {
      const orig = { matrix: [[1, 2], [3, 4]] };
      const next = setFieldValue(orig, 'matrix[1][0]', 99);
      expect(next.matrix).toEqual([[1, 2], [99, 4]]);
      expect(next.matrix[0]).toBe(orig.matrix[0]);
      expect(orig.matrix[1][0]).toBe(3);
    });

    it('creates missing intermediate arrays and objects based on segment type', () => {
      const next = setFieldValue<Rec>({}, 'albums[0].title', 'Debut');
      expect(Array.isArray(next.albums)).toBe(true);
      expect(next).toEqual({ albums: [{ title: 'Debut' }] });

      const mat = setFieldValue<Rec>({}, 'matrix[0][1]', 42);
      expect(Array.isArray(mat.matrix)).toBe(true);
      expect(Array.isArray((mat.matrix as unknown[])[0])).toBe(true);
      expect((mat.matrix as number[][])[0][1]).toBe(42);
    });

    it('preserves existing literal keys with brackets', () => {
      const orig: Rec = { 'items[0]': 'old', items: ['nested'] };
      const next = setFieldValue(orig, 'items[0]', 'new');
      expect(next['items[0]']).toBe('new');
      expect(next.items).toBe(orig.items);
    });

    it('blocks prototype pollution segments', () => {
      const orig: Rec = { a: 1 };
      expect(setFieldValue(orig, '__proto__.polluted', true)).toBe(orig);
      expect(setFieldValue(orig, 'a.constructor.prototype.polluted', true)).toBe(orig);
      expect(({} as Rec).polluted).toBeUndefined();
    });
  });

  describe('fieldPathsOverlap', () => {
    it('detects overlap across dotted and bracketed ancestors', () => {
      expect(fieldPathsOverlap('albums', 'albums[0].title')).toBe(true);
      expect(fieldPathsOverlap('albums[0].title', 'albums')).toBe(true);
      expect(fieldPathsOverlap('albums[0]', 'albums[0].title')).toBe(true);
      expect(fieldPathsOverlap('albums[0].title', 'albums[1].title')).toBe(false);
      expect(fieldPathsOverlap('address.city', 'address')).toBe(true);
      expect(fieldPathsOverlap('address.city', 'address.zip')).toBe(false);
      expect(fieldPathsOverlap('a', 'b')).toBe(false);
    });
  });

  describe('GridEngine integration', () => {
    interface Artist {
      id: string;
      name: string;
      albums: { title: string; year: number }[];
      scores: number[][];
    }

    const makeEngine = () =>
      new GridEngine<Artist>({
        columns: [
          { key: 'name', title: 'Name', field: 'name' },
          { key: 'firstAlbum', title: 'First Album', field: 'albums[0].title', sortable: true, filterable: true, editable: true },
          { key: 'score', title: 'Score', field: 'scores[1][0]', dataType: 'number', sortable: true, editable: true },
        ],
        rows: [
          { id: '1', name: 'Miles', albums: [{ title: 'Kind of Blue', year: 1959 }], scores: [[1, 2], [30, 4]] },
          { id: '2', name: 'Coltrane', albums: [{ title: 'A Love Supreme', year: 1965 }], scores: [[5, 6], [10, 8]] },
          { id: '3', name: 'Monk', albums: [{ title: 'Brilliant Corners', year: 1957 }], scores: [[9, 10], [20, 12]] },
        ],
        getRowId: (r) => r.id,
      });

    it('displays, sorts, and filters bracket-indexed columns', () => {
      const engine = makeEngine();
      const row1 = engine.getRowById('1')!;
      expect(engine.getCellValue(row1, 'firstAlbum')).toBe('Kind of Blue');
      expect(engine.getCellValue(row1, 'score')).toBe(30);

      engine.setSortModel([{ colKey: 'firstAlbum', direction: 'asc' }]);
      expect(engine.getState().visibleRows.map((r) => r.id)).toEqual(['2', '3', '1']);

      engine.setSortModel([{ colKey: 'score', direction: 'asc' }]);
      expect(engine.getState().visibleRows.map((r) => r.id)).toEqual(['2', '3', '1']);

      engine.setFilters([{ colKey: 'firstAlbum', operator: 'contains', value: 'love' }]);
      expect(engine.getState().visibleRows.map((r) => r.id)).toEqual(['2']);
    });

    it('supports quickSearch across bracket-indexed columns', () => {
      const cols: ColumnDef<Rec>[] = [{ key: 'firstAlbum', title: 'First Album', field: 'albums[0].title' }];
      const rows: GridRow<Rec>[] = [
        { id: '1', data: { albums: [{ title: 'Kind of Blue' }] } },
        { id: '2', data: { albums: [{ title: 'A Love Supreme' }] } },
      ];
      expect(filterRows(rows, cols, { quickSearch: 'supreme' }).map((r) => r.id)).toEqual(['2']);
    });

    it('edits and re-sorts bracket-indexed cells immutably', () => {
      const engine = makeEngine();
      const beforeAlbums = engine.getRowById('1')!.data.albums;
      engine.setSortModel([{ colKey: 'firstAlbum', direction: 'asc' }]);
      expect(engine.getState().visibleRows.map((r) => r.id)).toEqual(['2', '3', '1']);

      engine.updateCell('1', 'firstAlbum', '000 First');
      const afterRow = engine.getRowById('1')!;
      expect(afterRow.data.albums[0].title).toBe('000 First');
      expect(afterRow.data.albums[0].year).toBe(1959);
      expect(beforeAlbums[0].title).toBe('Kind of Blue');
      expect(engine.getState().visibleRows.map((r) => r.id)).toEqual(['1', '2', '3']);
    });

    it('writes bracket-indexed fields via applyExternalUpdate', () => {
      const engine = makeEngine();
      expect(engine.applyExternalUpdate('1', { firstAlbum: 'In a Silent Way', score: 99 })).toBe(true);
      const row = engine.getRowById('1')!;
      expect(engine.getCellValue(row, 'firstAlbum')).toBe('In a Silent Way');
      expect(engine.getCellValue(row, 'score')).toBe(99);
      expect(row.data.albums[0].year).toBe(1959);
      expect(row.data.scores[0]).toEqual([1, 2]);
      expect(row.data.scores[1]).toEqual([99, 4]);
    });
  });
});

describe('7.224 per-column sortCollation (accent and case options)', () => {
  const rowsOf = (entries: Array<{ v: string; tie: number }>): GridRow<Rec>[] =>
    entries.map((e, i) => ({ id: `r${i}`, data: { name: e.v, tie: e.tie } }));

  const sortWith = (
    entries: Array<{ v: string; tie: number }>,
    opts: { locale?: string; sortCollation?: SortCollationOptions; direction?: 'asc' | 'desc'; breakTies?: boolean }
  ): Array<{ v: string; tie: number }> => {
    const cols: ColumnDef<Rec>[] = [
      { key: 'name', title: 'Name', locale: opts.locale, sortCollation: opts.sortCollation },
      { key: 'tie', title: 'Tie', dataType: 'number' },
    ];
    const sortModel = opts.breakTies
      ? [
          { colKey: 'name', direction: opts.direction ?? 'asc' },
          { colKey: 'tie', direction: 'asc' as const },
        ]
      : [{ colKey: 'name', direction: opts.direction ?? 'asc' }];
    return sortRows(rowsOf(entries), cols, sortModel).map((r) => ({
      v: r.data.name as string,
      tie: r.data.tie as number,
    }));
  };

  it('defaults to base sensitivity (accent- and case-insensitive ties break on secondary column)', () => {
    const entries = [
      { v: 'café', tie: 3 },
      { v: 'CAFE', tie: 1 },
      { v: 'cafe', tie: 2 },
    ];
    expect(sortWith(entries, { locale: 'en', breakTies: true })).toEqual([
      { v: 'CAFE', tie: 1 },
      { v: 'cafe', tie: 2 },
      { v: 'café', tie: 3 },
    ]);
  });

  it('distinguishes accents while ignoring case when sensitivity is "accent"', () => {
    const entries = [
      { v: 'café', tie: 1 },
      { v: 'CAFE', tie: 3 },
      { v: 'cafe', tie: 2 },
      { v: 'CAFÉ', tie: 0 },
    ];
    // 'cafe' and 'CAFE' tie (sorted by tie: 2 before 3), both come before 'café'/'CAFÉ' (sorted by tie: 0 before 1)
    expect(sortWith(entries, { locale: 'en', sortCollation: { sensitivity: 'accent' }, breakTies: true })).toEqual([
      { v: 'cafe', tie: 2 },
      { v: 'CAFE', tie: 3 },
      { v: 'CAFÉ', tie: 0 },
      { v: 'café', tie: 1 },
    ]);
  });

  it('distinguishes case while ignoring accents when sensitivity is "case"', () => {
    const entries = [
      { v: 'Café', tie: 2 },
      { v: 'cafe', tie: 3 },
      { v: 'café', tie: 1 },
      { v: 'Cafe', tie: 4 },
    ];
    // With caseFirst: 'upper', 'Café'/'Cafe' tie and come before 'café'/'cafe' (which tie)
    expect(
      sortWith(entries, {
        locale: 'en',
        sortCollation: { sensitivity: 'case', caseFirst: 'upper' },
        breakTies: true,
      })
    ).toEqual([
      { v: 'Café', tie: 2 },
      { v: 'Cafe', tie: 4 },
      { v: 'café', tie: 1 },
      { v: 'cafe', tie: 3 },
    ]);

    // With caseFirst: 'lower', lowercase comes first
    expect(
      sortWith(entries, {
        locale: 'en',
        sortCollation: { sensitivity: 'case', caseFirst: 'lower' },
        breakTies: true,
      })
    ).toEqual([
      { v: 'café', tie: 1 },
      { v: 'cafe', tie: 3 },
      { v: 'Café', tie: 2 },
      { v: 'Cafe', tie: 4 },
    ]);
  });

  it('distinguishes both accents and case when sensitivity is "variant"', () => {
    const entries = [
      { v: 'CAFÉ', tie: 1 },
      { v: 'cafe', tie: 2 },
      { v: 'café', tie: 3 },
      { v: 'CAFE', tie: 4 },
    ];
    const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'variant', caseFirst: 'upper' });
    const expected = [...entries].sort((a, b) => collator.compare(a.v, b.v));
    expect(
      sortWith(entries, { locale: 'en', sortCollation: { sensitivity: 'variant', caseFirst: 'upper' } })
    ).toEqual(expected);
  });

  it('supports descending direction with caseFirst', () => {
    const entries = [
      { v: 'apple', tie: 1 },
      { v: 'Apple', tie: 2 },
      { v: 'Banana', tie: 3 },
    ];
    const asc = sortWith(entries, {
      locale: 'en',
      sortCollation: { sensitivity: 'case', caseFirst: 'upper' },
      direction: 'asc',
    }).map((e) => e.v);
    const desc = sortWith(entries, {
      locale: 'en',
      sortCollation: { sensitivity: 'case', caseFirst: 'upper' },
      direction: 'desc',
    }).map((e) => e.v);
    expect(asc).toEqual(['Apple', 'apple', 'Banana']);
    expect(desc).toEqual(['Banana', 'apple', 'Apple']);
  });

  it('supports numeric: false for lexicographic digit order', () => {
    const entries = [
      { v: 'item10', tie: 1 },
      { v: 'item2', tie: 2 },
      { v: 'item1', tie: 3 },
    ];
    expect(sortWith(entries, { locale: 'en' }).map((e) => e.v)).toEqual(['item1', 'item2', 'item10']);
    expect(sortWith(entries, { locale: 'en', sortCollation: { numeric: false } }).map((e) => e.v)).toEqual([
      'item1',
      'item10',
      'item2',
    ]);
  });

  it('supports ignorePunctuation', () => {
    const entries = [
      { v: 'a-b', tie: 2 },
      { v: 'ab', tie: 1 },
      { v: 'a.b', tie: 3 },
    ];
    expect(
      sortWith(entries, { locale: 'en', sortCollation: { ignorePunctuation: true }, breakTies: true })
    ).toEqual([
      { v: 'ab', tie: 1 },
      { v: 'a-b', tie: 2 },
      { v: 'a.b', tie: 3 },
    ]);
  });

  it('caches Intl.Collator instances per locale and collation options', () => {
    const a = naturalCollator('en', { sensitivity: 'case', caseFirst: 'upper' });
    const b = naturalCollator('en', { sensitivity: 'case', caseFirst: 'upper' });
    const c = naturalCollator('en', { sensitivity: 'accent' });
    const d = naturalCollator(undefined, { sensitivity: 'base', numeric: true });
    const e = naturalCollator();
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(d).toBe(e);
  });

  it('falls back cleanly on invalid locale while preserving collation options', () => {
    const collator = naturalCollator('not-a-valid-locale!!!', { sensitivity: 'case', caseFirst: 'upper' });
    expect(collator.compare('A', 'a')).toBeLessThan(0);
  });

  it('integrates with GridEngine sorting, getDistinctValues, comparator precedence, and column defaults', () => {
    const cols = resolveColumns<Rec>(
      [
        { key: 'word', title: 'Word' },
        { key: 'custom', title: 'Custom', sortCollation: { sensitivity: 'case', caseFirst: 'upper' }, comparator: (a, b) => String(b).localeCompare(String(a)) },
      ],
      { sortCollation: { sensitivity: 'case', caseFirst: 'upper' }, locale: 'en' }
    );
    const engine = new GridEngine<Rec>({
      columns: cols,
      rows: [
        { word: 'apple', custom: 'a' },
        { word: 'Apple', custom: 'b' },
        { word: 'banana', custom: 'c' },
      ],
    });
    engine.setSortModel([{ colKey: 'word', direction: 'asc' }]);
    expect(engine.getState().visibleRows.map((r) => r.data.word)).toEqual(['Apple', 'apple', 'banana']);
    expect(engine.getDistinctValues('word')).toEqual(['Apple', 'apple', 'banana']);

    // Custom comparator still wins over sortCollation
    engine.setSortModel([{ colKey: 'custom', direction: 'asc' }]);
    expect(engine.getState().visibleRows.map((r) => r.data.custom)).toEqual(['c', 'b', 'a']);
  });
});

describe('fieldPathsOverlap dotted vs bracket indexes', () => {
  it('treats albums.0.title and albums[0].title as overlapping', () => {
    expect(fieldPathsOverlap('albums.0.title', 'albums[0].title')).toBe(true);
    expect(fieldPathsOverlap('albums[0]', 'albums.0.title')).toBe(true);
    expect(fieldPathsOverlap('albums.0.title', 'albums[1].title')).toBe(false);
  });
});
