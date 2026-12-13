import { describe, it, expect } from 'vitest';
import { GridEngine, type ColumnDef } from '../index';
import { filterExpressionText, parseFilterExpression, suggestFilterExpression } from '../internal/filter-expression.js';

type Rec = Record<string, unknown>;
const columns: ColumnDef<Rec>[] = [
  { key: 'price', title: 'Price', dataType: 'number' },
  { key: 'region', title: 'Region' },
  { key: 'due', title: 'Due date', dataType: 'date' },
  { key: 'done', title: 'Done', dataType: 'boolean' },
];
const parse = (t: string) => parseFilterExpression(t, columns);

describe('parseFilterExpression', () => {
  it('reads the example from the roadmap', () => {
    const r = parse('[Price] > 100 AND [Region] = "EMEA"');
    expect(r.errors).toEqual([]);
    expect(r.filter).toEqual({
      logic: 'AND',
      conditions: [
        { colKey: 'price', operator: 'gt', value: 100 },
        { colKey: 'region', operator: 'equals', value: 'EMEA' },
      ],
    });
  });

  it('gives AND more weight than OR, and brackets override it', () => {
    expect(parse('[Price] > 1 OR [Price] < 0 AND [Region] = a').filter).toEqual({
      logic: 'OR',
      conditions: [
        { colKey: 'price', operator: 'gt', value: 1 },
        { logic: 'AND', conditions: [{ colKey: 'price', operator: 'lt', value: 0 }, { colKey: 'region', operator: 'equals', value: 'a' }] },
      ],
    });
    expect(parse('([Price] > 1 OR [Price] < 0) AND [Region] = a').filter?.logic).toBe('AND');
  });

  it('knows the word operators, any case, and columns by key or bare name', () => {
    expect(parse('region contains "ea"').filter?.conditions).toEqual([{ colKey: 'region', operator: 'contains', value: 'ea' }]);
    expect(parse('[region] NOT CONTAINS x').filter?.conditions[0]).toMatchObject({ operator: 'notContains' });
    expect(parse('[Region] starts with "N"').filter?.conditions[0]).toMatchObject({ operator: 'startsWith', value: 'N' });
    expect(parse('[Region] ends with S').filter?.conditions[0]).toMatchObject({ operator: 'endsWith' });
    expect(parse('[Region] matches "^N"').filter?.conditions[0]).toMatchObject({ operator: 'regex' });
    expect(parse('[Region] is not empty').filter?.conditions[0]).toEqual({ colKey: 'region', operator: 'isNotEmpty' });
    expect(parse('[Region] IS EMPTY').filter?.conditions[0]).toEqual({ colKey: 'region', operator: 'isEmpty' });
    expect(parse('[Price] between 10 and 20 and [Region] != x').filter?.conditions).toEqual([
      { colKey: 'price', operator: 'between', value: 10, valueTo: 20 },
      { colKey: 'region', operator: 'notEquals', value: 'x' },
    ]);
    expect(parse('[Region] in ("A", "B", C)').filter?.conditions[0]).toEqual({ colKey: 'region', operator: 'in', value: ['A', 'B', 'C'] });
    expect(parse('[Region] not in (A)').filter?.conditions[0]).toMatchObject({ operator: 'notIn' });
  });

  it('types values by column', () => {
    expect(parse('[Done] = true').filter?.conditions[0]).toMatchObject({ value: true });
    expect(parse('[Due date] >= 2024-03-01').filter?.conditions[0]).toMatchObject({ value: '2024-03-01' });
    expect(parse('[Price] >= -2.5').filter?.conditions[0]).toMatchObject({ value: -2.5 });
    expect(parse('[Region] = 42').filter?.conditions[0]).toMatchObject({ value: '42' });
    expect(parse("[Region] = 'it''s'").filter?.conditions[0]).toMatchObject({ value: "it's" });
  });

  it('is empty for no text and null with an error', () => {
    expect(parse('   ')).toMatchObject({ filter: null, errors: [], expecting: 'operand' });
    expect(parse('[Price] > 1').expecting).toBe('join');
  });

  it('says where the error is', () => {
    let r = parse('[Nope] > 1');
    expect(r.filter).toBeNull();
    expect(r.errors[0]).toMatchObject({ message: 'Unknown column [Nope]', start: 0, end: 6 });
    expect(r.tokens[0].kind).toBe('error');
    r = parse('[Price] > "high"');
    expect(r.errors[0].message).toBe('Price takes a number');
    r = parse('[Price] > 1 AND');
    expect(r.errors[0].message).toBe('Expected a condition');
    expect(r.expecting).toBe('operand');
    r = parse('([Price] > 1');
    expect(r.errors[0].message).toBe('Missing )');
    r = parse('[Price] > 1 )');
    expect(r.errors[0]).toMatchObject({ message: 'Unexpected )', start: 12 });
    r = parse('[Region] = "open');
    expect(r.errors[0].message).toBe('Unclosed quote');
    r = parse('[Price');
    expect(r.errors[0].message).toBe('Missing ]');
    r = parse('[Price] ~ 1');
    expect(r.errors[0].message).toBe('Expected a condition such as = or contains');
  });

  it('marks tokens for colouring', () => {
    const r = parse('[Price] > 100 AND [Region] contains "x"');
    expect(r.tokens.map((t) => t.kind)).toEqual(['column', 'operator', 'value', 'keyword', 'column', 'keyword', 'value']);
  });

  it('filters rows when applied to an engine', () => {
    const e = new GridEngine<Rec>({
      columns,
      rows: [
        { id: 1, price: 150, region: 'EMEA' },
        { id: 2, price: 150, region: 'APAC' },
        { id: 3, price: 50, region: 'EMEA' },
      ],
      getRowId: (r: Rec) => r.id as number,
    });
    e.setCompoundFilter(parse('[Price] > 100 AND [Region] = "EMEA"').filter);
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual([1]);
  });
});

describe('filterExpressionText', () => {
  it('prints a filter the parser reads back the same', () => {
    for (const text of [
      '[Price] > 100 AND [Region] = "EMEA"',
      '[Price] > 1 OR ([Price] < 0 AND [Region] != "a")',
      '[Region] in ("A", "B") AND [Price] between 1 and 2',
      '[Region] is not empty',
      '[Region] starts with "N" OR [Region] not contains "q"',
    ]) {
      const f = parse(text).filter;
      const back = filterExpressionText(f, columns);
      expect(back).toBe(text.replace(/\bnot in\b/, 'not in'));
      expect(parse(back as string).filter).toEqual(f);
    }
  });

  it('gives null for what a line cannot say, and nothing for no filter', () => {
    expect(filterExpressionText({ logic: 'AND', conditions: [{ colKey: 'region', operator: 'custom', value: 1 }] }, columns)).toBeNull();
    expect(filterExpressionText({ logic: 'AND', conditions: [{ colKey: 'nope', operator: 'equals', value: 1 }] }, columns)).toBeNull();
    expect(filterExpressionText(null, columns)).toBe('');
  });

  it('quotes text that looks like a number only for text columns', () => {
    expect(filterExpressionText({ logic: 'AND', conditions: [{ colKey: 'region', operator: 'equals', value: '42' }] }, columns)).toBe('[Region] = "42"');
    expect(filterExpressionText({ logic: 'AND', conditions: [{ colKey: 'price', operator: 'equals', value: '42' }] }, columns)).toBe('[Price] = 42');
  });
});

describe('suggestFilterExpression', () => {
  const values = (c: ColumnDef<Rec>) => (c.key === 'region' ? ['EMEA', 'APAC', 'EMEA', null, 'Say "hi"'] : []);
  const labels = (t: string, caret = t.length) => suggestFilterExpression(t, caret, columns, values).items.map((s) => s.label);

  it('offers columns at the start and after AND', () => {
    expect(labels('')).toEqual(['Price', 'Region', 'Due date', 'Done']);
    expect(labels('Pr')).toEqual(['Price']);
    expect(labels('[Price] > 1 AND ')).toEqual(['Price', 'Region', 'Due date', 'Done']);
    const s = suggestFilterExpression('[Price] > 1 AND [Re', 19, columns, values);
    expect(s).toMatchObject({ from: 16, to: 19 });
    expect(s.items).toEqual([{ label: 'Region', insert: '[Region]', kind: 'column' }]);
  });

  it('offers operators that fit the column', () => {
    expect(labels('[Price] ')).toContain('between');
    expect(labels('[Price] ')).not.toContain('contains');
    expect(labels('[Region] ')).toContain('contains');
    expect(labels('[Region] sta')).toEqual(['starts with']);
  });

  it('offers values, quoted, and the words that follow', () => {
    const items = suggestFilterExpression('[Region] = ', 11, columns, values).items;
    expect(items.map((i) => i.insert)).toEqual(['"EMEA"', '"APAC"', '"Say \\"hi\\""']);
    expect(labels('[Region] = EM')).toEqual(['EMEA']);
    expect(labels('[Region] = "EMEA" ')).toEqual(['AND', 'OR']);
    expect(labels('[Region] = "EMEA" a')).toEqual(['AND']);
    expect(labels('[Region] is ')).toEqual(['empty', 'not empty']);
    expect(labels('[Price] between 1 ')).toEqual(['and']);
  });

  it('offers nothing for a number column value, and works at a caret in the middle', () => {
    expect(labels('[Price] > ')).toEqual([]);
    expect(labels('[Region] = x AND [Price] > 1', 3)).toEqual(['Region']);
  });
});

describe('NOT', () => {
  it('turns a condition around', () => {
    expect(parse('NOT [Price] > 100').filter?.conditions).toEqual([{ colKey: 'price', operator: 'lte', value: 100 }]);
    expect(parse('not [Region] contains "ea"').filter?.conditions).toEqual([{ colKey: 'region', operator: 'notContains', value: 'ea' }]);
    expect(parse('![Region] = "x"').filter?.conditions).toEqual([{ colKey: 'region', operator: 'notEquals', value: 'x' }]);
    expect(parse('NOT [Region] is empty').filter?.conditions).toEqual([{ colKey: 'region', operator: 'isNotEmpty' }]);
    expect(parse('NOT NOT [Price] > 1').filter?.conditions).toEqual([{ colKey: 'price', operator: 'gt', value: 1 }]);
  });

  it('turns a bracket around by De Morgan and binds tighter than AND', () => {
    expect(parse('NOT ([Price] > 1 AND [Region] = a)').filter).toEqual({
      logic: 'OR',
      conditions: [{ colKey: 'price', operator: 'lte', value: 1 }, { colKey: 'region', operator: 'notEquals', value: 'a' }],
    });
    expect(parse('NOT [Price] > 1 AND [Region] = a').filter).toEqual({
      logic: 'AND',
      conditions: [{ colKey: 'price', operator: 'lte', value: 1 }, { colKey: 'region', operator: 'equals', value: 'a' }],
    });
    expect(parse('NOT [Price] between 1 and 5').filter).toEqual({
      logic: 'OR',
      conditions: [{ colKey: 'price', operator: 'lt', value: 1 }, { colKey: 'price', operator: 'gt', value: 5 }],
    });
  });

  it('says so when a condition has no opposite, and needs something after it', () => {
    expect(parse('NOT [Region] starts with a').errors[0].message).toContain('NOT cannot turn around');
    expect(parse('NOT').errors[0].message).toBe('Expected a condition');
    expect(parse('NOT [Nope] = 1').errors[0].message).toContain('Unknown column');
  });

  it('keeps a column called Not working', () => {
    const r = parseFilterExpression('not = 3', [{ key: 'n', title: 'Not', dataType: 'number' }]);
    expect(r.errors).toEqual([]);
    expect(r.filter?.conditions).toEqual([{ colKey: 'n', operator: 'equals', value: 3 }]);
  });
});

describe('relative dates', () => {
  it('reads named ranges', () => {
    expect(parse('[Due date] is today').filter?.conditions).toEqual([{ colKey: 'due', operator: 'relative', value: 'today' }]);
    expect(parse('due is this week').filter?.conditions[0]).toMatchObject({ value: 'thisWeek' });
    expect(parse('[Due date] is Last Month').filter?.conditions[0]).toMatchObject({ value: 'lastMonth' });
    expect(parse('[Due date] = next quarter').filter?.conditions[0]).toMatchObject({ value: 'nextQuarter' });
    expect(parse('[Due date] is last 7 days AND [Price] > 1').filter?.conditions[0]).toMatchObject({ value: 'last7Days' });
    expect(parse('[Due date] is next 30 days').filter?.conditions[0]).toMatchObject({ value: 'next30Days' });
  });

  it('negates with NOT only as a plain error, and rejects text columns and unknown ranges', () => {
    expect(parse('NOT [Due date] is today').errors[0].message).toContain('date range');
    expect(parse('[Region] is today').errors[0].message).toBe('Region is not a date column');
    expect(parse('[Due date] is this decade').errors[0].message).toContain('Unknown date range');
    expect(parse('[Due date] is last 7').errors[0].message).toBe('Expected days');
  });

  it('prints and reads back, and the filter runs', () => {
    const f = parse('[Due date] is this week').filter;
    expect(filterExpressionText(f, columns)).toBe('[Due date] is this week');
    expect(filterExpressionText(parse('[Due date] is last 30 days').filter, columns)).toBe('[Due date] is last 30 days');
    const e = new GridEngine<Rec>({
      columns,
      rows: [
        { id: 1, due: '2026-03-10' },
        { id: 2, due: '2026-01-01' },
      ],
      getRowId: (r) => r.id as number,
    });
    e.setCompoundFilter(parse('[Due date] is this year').filter);
    expect(e.getState().compoundFilter?.conditions).toEqual([{ colKey: 'due', operator: 'relative', value: 'thisYear' }]);
    e.setCompoundFilter(parse('[Due date] is today').filter);
    expect(e.getState().visibleRows).toHaveLength(0);
  });

  it('suggests ranges for a date column', () => {
    expect(suggestFilterExpression('[Due date] ', 11, columns).items.map((i) => i.label)).toContain('is today');
  });
});
