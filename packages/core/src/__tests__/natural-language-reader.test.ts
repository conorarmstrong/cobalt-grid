import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GridEngine, applyNaturalLanguageQuery, type ColumnDef } from '../index';
import { readDatePhrase } from '../natural-language-dates';

interface Deal {
  id: string;
  name: string;
  region: string;
  city: string;
  revenue: number;
  units: number;
  status: string | null;
  due: string;
  closed: string;
  active: boolean;
}

const cols: ColumnDef<Deal>[] = [
  { key: 'name', title: 'Name' },
  { key: 'region', title: 'Sales Region' },
  { key: 'city', title: 'City' },
  { key: 'revenue', title: 'Total Revenue', dataType: 'currency' },
  { key: 'units', title: 'Units', dataType: 'number' },
  { key: 'status', title: 'Status' },
  { key: 'due', title: 'Due Date', dataType: 'date' },
  { key: 'closed', title: 'Closed At', dataType: 'date' },
  { key: 'active', title: 'Active', dataType: 'boolean' },
];

// "Today" is Wednesday 15 May 2024. A week runs Monday to Sunday.
const deals: Deal[] = [
  { id: '1', name: 'Alpha', region: 'EMEA', city: 'Berlin', revenue: 120000, units: 12, status: 'Done', due: '2024-05-15', closed: '2024-05-01', active: true },
  { id: '2', name: 'Beta', region: 'AMER', city: 'Boston', revenue: 45000, units: 3, status: 'Todo', due: '2024-05-08', closed: '2024-03-10', active: false },
  { id: '3', name: 'Gamma', region: 'EMEA', city: 'Paris', revenue: 250000, units: 30, status: 'In Progress', due: '2024-05-20', closed: '2024-03-31', active: true },
  { id: '4', name: 'Delta', region: 'APAC', city: 'Tokyo', revenue: 9000, units: 1, status: null, due: '2024-04-02', closed: '2023-12-31', active: true },
  { id: '5', name: 'Epsilon', region: 'AMER', city: 'Boston', revenue: 60000, units: 6, status: 'Done', due: '2023-12-31', closed: '2024-05-14', active: false },
  { id: '6', name: 'Zeta', region: 'EMEA', city: 'Berlin', revenue: 75000, units: 8, status: 'Todo', due: '2024-06-10', closed: '2024-01-15', active: true },
];

const make = (columns: ColumnDef<Deal>[] = cols) => new GridEngine<Deal>({ rows: deals, columns });
const shown = (e: GridEngine<Deal>) =>
  e.getState().visibleRows.filter((r) => r.kind !== 'group').map((r) => r.data.name).sort();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2024, 4, 15, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

describe('readDatePhrase', () => {
  it.each([
    ['today', '2024-05-15', '2024-05-15'],
    ['yesterday', '2024-05-14', '2024-05-14'],
    ['tomorrow', '2024-05-16', '2024-05-16'],
    ['this week', '2024-05-13', '2024-05-19'],
    ['last week', '2024-05-06', '2024-05-12'],
    ['next week', '2024-05-20', '2024-05-26'],
    ['this month', '2024-05-01', '2024-05-31'],
    ['last month', '2024-04-01', '2024-04-30'],
    ['this quarter', '2024-04-01', '2024-06-30'],
    ['last year', '2023-01-01', '2023-12-31'],
    ['last 7 days', '2024-05-09', '2024-05-15'],
    ['past 10 days', '2024-05-06', '2024-05-15'],
    ['next 3 days', '2024-05-15', '2024-05-17'],
    ['last 2 weeks', '2024-05-02', '2024-05-15'],
    ['last 3 months', '2024-02-16', '2024-05-15'],
    ['next 2 months', '2024-05-15', '2024-07-14'],
    ['March', '2024-03-01', '2024-03-31'],
    ['in march', '2024-03-01', '2024-03-31'],
    ['Feb 2023', '2023-02-01', '2023-02-28'],
    ['february 2024', '2024-02-01', '2024-02-29'],
    ['2024', '2024-01-01', '2024-12-31'],
    ['Q1 2024', '2024-01-01', '2024-03-31'],
    ['q4', '2024-10-01', '2024-12-31'],
    ['2024-03-05', '2024-03-05', '2024-03-05'],
    ['2024-03', '2024-03-01', '2024-03-31'],
    ['5 March 2024', '2024-03-05', '2024-03-05'],
    ['5th of March', '2024-03-05', '2024-03-05'],
    ['March 5th, 2024', '2024-03-05', '2024-03-05'],
    ['Mar 5', '2024-03-05', '2024-03-05'],
    ['25/12/2023', '2023-12-25', '2023-12-25'],
    ['12/25/2023', '2023-12-25', '2023-12-25'],
  ])('reads "%s"', (text, from, to) => {
    expect(readDatePhrase(text, 'en-US', new Date(2024, 4, 15))).toMatchObject({ from, to });
  });

  it('reads 3/4/2024 by the locale', () => {
    expect(readDatePhrase('3/4/2024', 'en-US', new Date(2024, 4, 15))?.from).toBe('2024-03-04');
    expect(readDatePhrase('3/4/2024', 'en-GB', new Date(2024, 4, 15))?.from).toBe('2024-04-03');
  });

  it('reads month names of the locale', () => {
    expect(readDatePhrase('März 2024', 'de-DE', new Date(2024, 4, 15))).toMatchObject({ from: '2024-03-01', to: '2024-03-31' });
    expect(readDatePhrase('15 mai 2024', 'fr-FR', new Date(2024, 4, 15))?.from).toBe('2024-05-15');
  });

  it('names the relative condition where there is one', () => {
    expect(readDatePhrase('last week')?.relative).toBe('lastWeek');
    expect(readDatePhrase('last 30 days')?.relative).toBe('last30Days');
    expect(readDatePhrase('March')?.relative).toBeUndefined();
  });

  it('clamps the day at the end of a shorter month', () => {
    expect(readDatePhrase('last 1 month', 'en-US', new Date(2024, 4, 31))).toEqual({ from: '2024-05-01', to: '2024-05-31' });
    expect(readDatePhrase('next 1 month', 'en-US', new Date(2024, 0, 31))).toEqual({ from: '2024-01-31', to: '2024-02-29' });
    expect(readDatePhrase('next 1 year', 'en-US', new Date(2024, 1, 29))).toEqual({ from: '2024-02-29', to: '2025-02-28' });
    expect(readDatePhrase('last 1 year', 'en-US', new Date(2024, 1, 29))).toEqual({ from: '2023-03-01', to: '2024-02-29' });
    expect(readDatePhrase('last 3 months', 'en-US', new Date(2024, 4, 31))).toEqual({ from: '2024-03-01', to: '2024-05-31' });
  });

  it.each(['', 'soonish', '31 February', '2024-13-01', '99', 'last 0 days'])('refuses "%s"', (text) => {
    expect(readDatePhrase(text, 'en-US', new Date(2024, 4, 15))).toBeNull();
  });
});

describe('dates in a filter', () => {
  it.each([
    ['due date is today', ['Alpha']],
    ['due date today', ['Alpha']],
    ['due today', ['Alpha']],
    ['due date yesterday', []],
    ['due date last week', ['Beta']],
    ['due date this week', ['Alpha']],
    ['due date next week', ['Gamma']],
    ['due date last month', ['Delta']],
    ['due date in the last 30 days', ['Alpha', 'Beta']],
    ['due date in the last 7 days', ['Alpha']],
    ['due date before today', ['Beta', 'Delta', 'Epsilon']],
    ['due date after today', ['Gamma', 'Zeta']],
    ['due date on or before today', ['Alpha', 'Beta', 'Delta', 'Epsilon']],
    ['due date on or after today', ['Alpha', 'Gamma', 'Zeta']],
    ['due date since 8 May', ['Alpha', 'Beta', 'Gamma', 'Zeta']],
    ['due date until 8 May', ['Beta', 'Delta', 'Epsilon']],
    ['due date before 2024-04-10', ['Delta', 'Epsilon']],
    ['due date after 2024-05-15', ['Gamma', 'Zeta']],
    ['due date = 2024-05-08', ['Beta']],
    ['due date on 8 May 2024', ['Beta']],
    ['due date in May', ['Alpha', 'Beta', 'Gamma']],
    ['due date in May 2024', ['Alpha', 'Beta', 'Gamma']],
    ['due date in April', ['Delta']],
    ['due date in 2023', ['Epsilon']],
    ['due date in 2024', ['Alpha', 'Beta', 'Delta', 'Gamma', 'Zeta']],
    ['due date in Q2 2024', ['Alpha', 'Beta', 'Delta', 'Gamma', 'Zeta']],
    ['due date between 1 May and 31 May', ['Alpha', 'Beta', 'Gamma']],
    ['due date between 2024-05-01 and 2024-05-15', ['Alpha', 'Beta']],
    ['due date from 1 April to 30 April', ['Delta']],
    ['due date between April and May', ['Alpha', 'Beta', 'Delta', 'Gamma']],
    ['due date is not today', ['Beta', 'Delta', 'Epsilon', 'Gamma', 'Zeta']],
    ['due date not in May', ['Delta', 'Epsilon', 'Zeta']],
    ['due date is not before today', ['Alpha', 'Gamma', 'Zeta']],
    ['closed last month', []],
    ['closed in March', ['Beta', 'Gamma']],
    ['closed after 1 May', ['Epsilon']],
    ['closed on or after 1 May', ['Alpha', 'Epsilon']],
    ['closed before 2024', ['Delta']],
    ['closed in Q1', ['Beta', 'Gamma', 'Zeta']],
  ])('"%s"', (q, expected) => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, q);
    expect(res.type).toBe('filter');
    expect(shown(e)).toEqual([...expected].sort());
  });

  it('uses the relative condition for a named range so it stays live', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'due date last week');
    expect(e.getState().filters[0]).toMatchObject({ colKey: 'due', operator: 'relative', value: 'lastWeek' });
  });

  it('stores days as yyyy-mm-dd, from any way of writing them', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'due date after 5 March 2024');
    expect(e.getState().filters[0]).toMatchObject({ operator: 'gt', value: '2024-03-05' });
    applyNaturalLanguageQuery(e, 'due date between 1 May and 15 May 2024');
    expect(e.getState().filters[0]).toMatchObject({ operator: 'between', value: '2024-05-01', valueTo: '2024-05-15' });
  });

  it('reads numeric dates by the column locale', () => {
    const e = make(cols.map((c) => (c.key === 'due' ? { ...c, locale: 'en-GB' } : c)));
    applyNaturalLanguageQuery(e, 'due date after 08/05/2024');
    expect(e.getState().filters[0].value).toBe('2024-05-08');
  });

  it('does not read a date for a column that is not a date', () => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, 'name is today');
    expect(res.type).toBe('filter');
    expect(e.getState().filters[0]).toMatchObject({ colKey: 'name', operator: 'equals', value: 'today' });
  });

  it('refuses a date it cannot read without changing the grid', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'due date after soonish');
    expect(e.getState().filters[0]).toMatchObject({ colKey: 'due', operator: 'gt', value: 'soonish' });
  });
});

describe('numbers in a filter', () => {
  it.each([
    ['revenue over 100k', ['Alpha', 'Gamma']],
    ['revenue greater than 100,000', ['Alpha', 'Gamma']],
    ['revenue at least 120000', ['Alpha', 'Gamma']],
    ['revenue at most 9000', ['Delta']],
    ['revenue up to 45000', ['Beta', 'Delta']],
    ['revenue no more than 45000', ['Beta', 'Delta']],
    ['revenue minimum 120k', ['Alpha', 'Gamma']],
    ['revenue max 9k', ['Delta']],
    ['revenue between 40k and 70k', ['Beta', 'Epsilon']],
    ['revenue from 40k to 70k', ['Beta', 'Epsilon']],
    ['revenue 40k to 70k', ['Beta', 'Epsilon']],
    ['revenue 40000-70000', ['Beta', 'Epsilon']],
    ['units 3 to 8', ['Beta', 'Epsilon', 'Zeta']],
    ['revenue within 40k and 70k', ['Beta', 'Epsilon']],
    ['revenue 120k or more', ['Alpha', 'Gamma']],
    ['revenue 120k+', ['Alpha', 'Gamma']],
    ['revenue 45k or less', ['Beta', 'Delta']],
    ['revenue 1.2 million or more', []],
    ['revenue over 0.1 million', ['Alpha', 'Gamma']],
    ['revenue over 100 thousand', ['Alpha', 'Gamma']],
    ['revenue over 100000 dollars', ['Alpha', 'Gamma']],
    ['revenue not over 60k', ['Beta', 'Delta', 'Epsilon']],
    ['revenue is not between 40k and 70k', ['Alpha', 'Delta', 'Gamma', 'Zeta']],
    ['revenue not under 75000', ['Alpha', 'Gamma', 'Zeta']],
    ['units is positive', ['Alpha', 'Beta', 'Delta', 'Epsilon', 'Gamma', 'Zeta']],
    ['units is negative', []],
    ['units is not 3', ['Alpha', 'Delta', 'Epsilon', 'Gamma', 'Zeta']],
    ['units except 3', ['Alpha', 'Delta', 'Epsilon', 'Gamma', 'Zeta']],
    ['units isn\'t 3', ['Alpha', 'Delta', 'Epsilon', 'Gamma', 'Zeta']],
    ['units is 3 or 6', ['Beta', 'Epsilon']],
    ['units in 3, 6', ['Beta', 'Epsilon']],
    ['units is not in 3, 6', ['Alpha', 'Delta', 'Gamma', 'Zeta']],
    ['total revenue over 100k', ['Alpha', 'Gamma']],
    ['revenue over 50k and under 100k', ['Epsilon', 'Zeta']],
  ])('"%s"', (q, expected) => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, q);
    expect(res.type).toBe('filter');
    expect(shown(e)).toEqual([...expected].sort());
  });

  it('keeps a number range as one between condition', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'revenue 40k to 70k');
    expect(e.getState().filters).toEqual([{ colKey: 'revenue', operator: 'between', value: 40000, valueTo: 70000 }]);
  });

  it('reads numbers by the locale', () => {
    const rows = [
      { id: '1', n: 1.5 },
      { id: '2', n: 1234.5 },
      { id: '3', n: 20 },
    ];
    const de = new GridEngine<{ id: string; n: number }>({ rows, columns: [{ key: 'n', title: 'N', dataType: 'number', locale: 'de-DE' }] });
    applyNaturalLanguageQuery(de, 'n over 1,5');
    expect(de.getState().filters[0].value).toBe(1.5);
    applyNaturalLanguageQuery(de, 'n over 1.234,5');
    expect(de.getState().filters[0].value).toBe(1234.5);
    applyNaturalLanguageQuery(de, 'n between 1,2 and 1.300,9');
    expect(de.getState().filters[0]).toMatchObject({ value: 1.2, valueTo: 1300.9 });
    applyNaturalLanguageQuery(de, 'n over 1 234,5');
    expect(de.getState().filters[0].value).toBe(1234.5);
    const fr = new GridEngine<{ id: string; n: number }>({ rows, columns: [{ key: 'n', title: 'N', dataType: 'number', locale: 'fr-FR' }] });
    applyNaturalLanguageQuery(fr, 'n over 1 234,5');
    expect(fr.getState().filters[0].value).toBe(1234.5);
    const en = new GridEngine<{ id: string; n: number }>({ rows, columns: [{ key: 'n', title: 'N', dataType: 'number' }] });
    applyNaturalLanguageQuery(en, 'n over 1,234.5');
    expect(en.getState().filters[0].value).toBe(1234.5);
  });
});

describe('negation', () => {
  it.each([
    ['region is not EMEA', ['Beta', 'Delta', 'Epsilon']],
    ['region isn\'t EMEA', ['Beta', 'Delta', 'Epsilon']],
    ['region except EMEA', ['Beta', 'Delta', 'Epsilon']],
    ['region excluding EMEA', ['Beta', 'Delta', 'Epsilon']],
    ['region other than EMEA', ['Beta', 'Delta', 'Epsilon']],
    ['region not in EMEA, AMER', ['Delta']],
    ['region is not EMEA or AMER', ['Delta']],
    ['name does not contain a', ['Epsilon']],
    ['name without eta', ['Alpha', 'Delta', 'Epsilon', 'Gamma']],
    ['status is not empty', ['Alpha', 'Beta', 'Epsilon', 'Gamma', 'Zeta']],
    ['status is not Done', ['Beta', 'Gamma', 'Zeta']],
    ['not EMEA', ['Beta', 'Delta', 'Epsilon']],
    ['except EMEA', ['Beta', 'Delta', 'Epsilon']],
    ['without EMEA', ['Beta', 'Delta', 'Epsilon']],
    ['everything but not APAC', ['Alpha', 'Beta', 'Epsilon', 'Gamma', 'Zeta']],
    ['not EMEA and not AMER', ['Delta']],
    ['not EMEA or AMER', ['Delta']],
    ['not EMEA, AMER', ['Delta']],
    ['not Berlin', ['Beta', 'Delta', 'Epsilon', 'Gamma']],
  ])('"%s"', (q, expected) => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, q);
    expect(res.type).toBe('filter');
    expect(shown(e)).toEqual([...expected].sort());
  });

  it('shows the words the user wrote in the chip', () => {
    const e = make();
    expect(applyNaturalLanguageQuery(e, 'region is not EMEA').chips).toEqual(['Sales Region is not EMEA']);
  });

  it('finds deals missing a column, or holding one', () => {
    const e = make();
    expect(applyNaturalLanguageQuery(e, 'deals without a status').type).toBe('filter');
    expect(shown(e)).toEqual(['Delta']);
    applyNaturalLanguageQuery(e, 'clear filters');
    applyNaturalLanguageQuery(e, 'show deals with a status');
    expect(shown(e)).toEqual(['Alpha', 'Beta', 'Epsilon', 'Gamma', 'Zeta']);
  });
});

describe('several columns in one phrase', () => {
  it.each([
    ['region is EMEA and revenue over 100k', ['Alpha', 'Gamma']],
    ['region is EMEA, revenue over 100k', ['Alpha', 'Gamma']],
    ['region is EMEA or revenue over 100k', ['Alpha', 'Gamma', 'Zeta']],
    ['region is APAC or revenue over 200k', ['Delta', 'Gamma']],
    ['region is APAC or region is AMER', ['Beta', 'Delta', 'Epsilon']],
    ['region is APAC or AMER', ['Beta', 'Delta', 'Epsilon']],
    ['revenue under 10k or over 200k', ['Delta', 'Gamma']],
    ['revenue under 10k or revenue over 200k', ['Delta', 'Gamma']],
    ['units under 2 or revenue over 200k or region is AMER', ['Beta', 'Delta', 'Epsilon', 'Gamma']],
    ['region is EMEA and units over 10 or region is APAC', ['Alpha', 'Delta', 'Gamma']],
    ['region is AMER and active is false and revenue over 50k', ['Epsilon']],
    ['active is true and status is Done or status is Todo', ['Alpha', 'Beta', 'Zeta']],
    ['city is Berlin and revenue over 100k', ['Alpha']],
    ['due date last week or closed last month', ['Beta']],
    ['filter region is EMEA and revenue > 100k', ['Alpha', 'Gamma']],
  ])('"%s"', (q, expected) => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, q);
    expect(res.type).toBe('filter');
    expect(shown(e)).toEqual([...expected].sort());
  });

  it('uses a compound filter for or and plain filters for and', () => {
    const a = make();
    applyNaturalLanguageQuery(a, 'region is EMEA and revenue over 100k');
    expect(a.getState().filters).toHaveLength(2);
    expect(a.getState().compoundFilter).toBeNull();
    const b = make();
    applyNaturalLanguageQuery(b, 'region is EMEA or revenue over 100k');
    expect(b.getState().filters).toHaveLength(0);
    expect(b.getState().compoundFilter).toMatchObject({ logic: 'OR' });
    expect(b.getState().compoundFilter?.conditions).toHaveLength(2);
  });

  it('keeps one column "or" as extra conditions on that column', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'revenue under 10k or over 200k');
    expect(e.getState().filters).toEqual([
      { colKey: 'revenue', operator: 'lt', value: 10000, extraConditions: [{ operator: 'gt', value: 200000 }], extraLogic: 'OR' },
    ]);
  });

  it('binds and tighter than or', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'region is EMEA and units over 10 or region is APAC');
    const c = e.getState().compoundFilter!;
    expect(c.logic).toBe('OR');
    expect(c.conditions).toHaveLength(2);
    expect(c.conditions[0]).toMatchObject({ logic: 'AND' });
  });

  it('writes every condition in the summary and the chips', () => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, 'region is EMEA or revenue over 100k');
    expect(res.summary).toBe('Filtered Sales Region is EMEA or Total Revenue over 100k');
    expect(res.chips).toEqual(['Sales Region is EMEA', 'or Total Revenue over 100k']);
  });

  it('does not split "or" inside a value or a quote', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'name contains "alpha or beta"');
    expect(e.getState().filters).toHaveLength(1);
    expect(e.getState().filters[0].value).toBe('alpha or beta');
  });

  it('a later query without "or" leaves a compound filter alone and replaces the column filters it names', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'region is EMEA or revenue over 200k');
    applyNaturalLanguageQuery(e, 'units over 2');
    expect(e.getState().compoundFilter).not.toBeNull();
    expect(shown(e)).toEqual(['Alpha', 'Gamma', 'Zeta']);
  });
});

describe('a compound filter from an earlier phrase', () => {
  it('is dropped when a later phrase filters a column it names', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'region is EMEA or units over 20');
    expect(e.getState().compoundFilter).not.toBeNull();
    applyNaturalLanguageQuery(e, 'region is APAC');
    expect(e.getState().compoundFilter).toBeNull();
    expect(shown(e)).toEqual(['Delta']);
  });

  it('puts a continuation after an and into the right group: (a and b) or c', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'region is EMEA and revenue over 100k or revenue under 10k');
    // EMEA and over 100k: Alpha, Gamma. Or under 10k: Delta.
    expect(shown(e)).toEqual(['Alpha', 'Delta', 'Gamma']);
  });

  it('still folds a continuation on the first column: a, b or c is a or b', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'revenue over 200k or revenue under 10k');
    expect(shown(e)).toEqual(['Delta', 'Gamma']);
  });
});

describe('text values that end in a money word', () => {
  const named: Deal[] = [
    ...deals,
    { id: '7', name: 'Euro Trading', region: 'EMEA', city: 'Pound', revenue: 1, units: 1, status: 'USD', due: '2024-05-15', closed: '2024-05-01', active: true },
  ];
  const makeNamed = () => new GridEngine<Deal>({ rows: named, columns: cols });
  it.each([
    ['name contains Euro', ['Euro Trading']],
    ['city is Pound', ['Euro Trading']],
    ['status is USD', ['Euro Trading']],
  ])('"%s" keeps the word', (q, expected) => {
    const e = makeNamed();
    applyNaturalLanguageQuery(e, q);
    expect(e.getState().filters[0].value).not.toBe('');
    expect(shown(e)).toEqual(expected);
  });

  it('still reads a money word after a number', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'revenue over 100000 euros');
    expect(shown(e)).toEqual(['Alpha', 'Gamma']);
  });
});

describe('column names and synonyms', () => {
  it.each([
    ['region is EMEA', 'region', ['Alpha', 'Gamma', 'Zeta']],
    ['sales region is EMEA', 'region', ['Alpha', 'Gamma', 'Zeta']],
    ['revenue over 100k', 'revenue', ['Alpha', 'Gamma']],
    ['income over 100k', 'revenue', ['Alpha', 'Gamma']],
    ['turnover over 100k', 'revenue', ['Alpha', 'Gamma']],
    ['total over 100k', 'revenue', ['Alpha', 'Gamma']],
    ['name is Alpha', 'name', ['Alpha']],
    ['title is Alpha', 'name', ['Alpha']],
    ['territory is APAC', 'region', ['Delta']],
    ['town is Tokyo', 'city', ['Delta']],
    ['stage is Todo', 'status', ['Beta', 'Zeta']],
    ['quantity over 20', 'units', ['Gamma']],
    ['qty over 20', 'units', ['Gamma']],
    ['due is today', 'due', ['Alpha']],
    ['closed is in March', 'closed', ['Beta', 'Gamma']],
  ])('"%s" reads the %s column', (q, key, expected) => {
    const e = make();
    applyNaturalLanguageQuery(e, q);
    expect(e.getState().filters[0]?.colKey).toBe(key);
    expect(shown(e)).toEqual([...expected].sort());
  });

  it('does not guess when two columns share a word', () => {
    const rows = [{ id: '1', a: '2024-05-15', b: '2024-05-15' }];
    const e = new GridEngine<{ id: string; a: string; b: string }>({
      rows,
      columns: [{ key: 'a', title: 'Created Date', dataType: 'date' }, { key: 'b', title: 'Due Date', dataType: 'date' }],
    });
    const res = applyNaturalLanguageQuery(e, 'date is today');
    expect(e.getState().filters).toHaveLength(0);
    expect(res.type).not.toBe('filter');
    expect(applyNaturalLanguageQuery(e, 'due date is today').type).toBe('filter');
  });

  it('leaves the old exact matches as they were', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'sort by units desc');
    expect(e.getState().sortModel).toEqual([{ colKey: 'units', direction: 'desc' }]);
    const r = applyNaturalLanguageQuery(e, 'hide nonsense');
    expect(r.type).toBe('unknown');
  });
});

describe('words that are values the columns hold', () => {
  it.each([
    ['EMEA', ['Alpha', 'Gamma', 'Zeta']],
    ['emea', ['Alpha', 'Gamma', 'Zeta']],
    ['show EMEA', ['Alpha', 'Gamma', 'Zeta']],
    ['show me all the EMEA deals', ['Alpha', 'Gamma', 'Zeta']],
    ['EMEA deals', ['Alpha', 'Gamma', 'Zeta']],
    ['Berlin', ['Alpha', 'Zeta']],
    ['EMEA and APAC', ['Alpha', 'Delta', 'Gamma', 'Zeta']],
    ['EMEA or APAC', ['Alpha', 'Delta', 'Gamma', 'Zeta']],
    ['EMEA Berlin', ['Alpha', 'Zeta']],
    ['EMEA in Berlin', ['Alpha', 'Zeta']],
    ['Done deals', ['Alpha', 'Epsilon']],
    ['In Progress', ['Gamma']],
    ['EMEA deals with revenue over 100k', ['Alpha', 'Gamma']],
    ['Boston, not Todo', ['Epsilon']],
    ['AMER except Todo', ['Epsilon']],
    ['Berlin or Tokyo', ['Alpha', 'Delta', 'Zeta']],
    ['Berlin or revenue over 200k', ['Alpha', 'Gamma', 'Zeta']],
  ])('"%s"', (q, expected) => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, q);
    expect(res.type).toBe('filter');
    expect(shown(e)).toEqual([...expected].sort());
  });

  it('writes the value as the column holds it', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'emea or apac');
    expect(e.getState().filters[0]).toMatchObject({ colKey: 'region', operator: 'in', value: ['EMEA', 'APAC'] });
    const f = make();
    applyNaturalLanguageQuery(f, 'region in emea, amer');
    expect(f.getState().filters[0].value).toEqual(['EMEA', 'AMER']);
  });

  it('falls back to a search when a word is not a value', () => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, 'quarterly renewal contracts');
    expect(res.type).toBe('search');
    expect(e.getState().quickSearch).toBe('quarterly renewal contracts');
  });

  it('skips a column whose values never repeat, such as names', () => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, 'Alpha');
    expect(res.type).toBe('search');
  });

  it('skips a value two columns hold', () => {
    const rows = [
      { id: '1', a: 'Red', b: 'Red' },
      { id: '2', a: 'Red', b: 'Blue' },
      { id: '3', a: 'Green', b: 'Blue' },
    ];
    const e = new GridEngine<{ id: string; a: string; b: string }>({ rows, columns: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }] });
    expect(applyNaturalLanguageQuery(e, 'Red').type).toBe('search');
    expect(applyNaturalLanguageQuery(e, 'Green').type).toBe('filter');
  });

  it('matches whole words only', () => {
    const e = make();
    expect(applyNaturalLanguageQuery(e, 'EMEAS').type).toBe('search');
  });

  it('reads the values of a select column from its options', () => {
    const rows = [{ id: '1', s: 'in-progress' }, { id: '2', s: 'done' }];
    const e = new GridEngine<{ id: string; s: string }>({
      rows,
      columns: [{ key: 's', title: 'S', dataType: 'select', options: [{ value: 'in-progress', label: 'In progress' }, { value: 'done', label: 'Done' }] }],
    });
    expect(applyNaturalLanguageQuery(e, 'done').type).toBe('filter');
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['2']);
  });
});

describe('what it still cannot read', () => {
  it('reports a column it does not know', () => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, 'filter nonsense over 5');
    expect(res.type).toBe('unknown');
    expect(e.getState().filters).toHaveLength(0);
  });

  it('keeps sort, group and column commands as they were', () => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, 'region is EMEA and sort by revenue desc');
    expect(res.type).toBe('multi');
    expect(e.getState().sortModel).toEqual([{ colKey: 'revenue', direction: 'desc' }]);
    expect(shown(e)).toEqual(['Alpha', 'Gamma', 'Zeta']);
  });
});
