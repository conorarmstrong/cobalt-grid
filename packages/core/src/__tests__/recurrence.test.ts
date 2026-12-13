import { describe, it, expect } from 'vitest';
import { expandRecurrence, formatRecurrenceRule, parseRecurrenceRule } from '../index';

const dates = (ms: number[]) => ms.map((m) => new Date(m).toISOString().slice(0, 16).replace('T', ' '));
const run = (start: string, rule: string, extra: Record<string, unknown> = {}) =>
  dates(expandRecurrence({ start, rule, ...extra }));

describe('parseRecurrenceRule', () => {
  it('reads the supported parts', () => {
    expect(parseRecurrenceRule('RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=5;BYDAY=mo,WE;WKST=SU')).toEqual({
      freq: 'WEEKLY',
      interval: 2,
      count: 5,
      byDay: ['MO', 'WE'],
      weekStart: 'SU',
    });
    expect(parseRecurrenceRule('FREQ=MONTHLY;BYMONTHDAY=1,-1;UNTIL=20270101')).toMatchObject({ byMonthDay: [1, -1], until: '20270101' });
    expect(parseRecurrenceRule('FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU').byDay).toEqual(['-1SU']);
  });
  it('rejects a rule with no known frequency', () => {
    expect(() => parseRecurrenceRule('COUNT=3')).toThrow('Unsupported recurrence rule');
    expect(() => parseRecurrenceRule('FREQ=HOURLY')).toThrow();
  });
  it('writes a rule back', () => {
    const text = 'FREQ=WEEKLY;INTERVAL=2;COUNT=5;BYDAY=MO,WE';
    expect(formatRecurrenceRule(parseRecurrenceRule(text))).toBe(text);
  });
});

describe('daily', () => {
  it('repeats with a count and keeps the time of day', () => {
    expect(run('2026-12-07T09:30', 'FREQ=DAILY;COUNT=3')).toEqual(['2026-12-07 09:30', '2026-12-08 09:30', '2026-12-09 09:30']);
  });
  it('honours the interval', () => {
    expect(run('2026-12-30', 'FREQ=DAILY;INTERVAL=3;COUNT=3')).toEqual(['2026-12-30 00:00', '2027-01-02 00:00', '2027-01-05 00:00']);
  });
  it('stops at until, which is included', () => {
    expect(run('2026-12-07T09:00', 'FREQ=DAILY;UNTIL=20261209')).toEqual(['2026-12-07 09:00', '2026-12-08 09:00', '2026-12-09 09:00']);
    expect(run('2026-12-07T09:00', 'FREQ=DAILY;UNTIL=2026-12-08')).toEqual(['2026-12-07 09:00', '2026-12-08 09:00']);
  });
  it('filters by weekday', () => {
    expect(run('2026-12-07', 'FREQ=DAILY;BYDAY=MO,FR;COUNT=4')).toEqual(['2026-12-07 00:00', '2026-12-11 00:00', '2026-12-14 00:00', '2026-12-18 00:00']);
  });
});

describe('weekly', () => {
  it('uses the weekday of the start by default', () => {
    expect(run('2026-12-09', 'FREQ=WEEKLY;COUNT=3')).toEqual(['2026-12-09 00:00', '2026-12-16 00:00', '2026-12-23 00:00']);
  });
  it('repeats on several days, never before the start', () => {
    // 2026-12-09 is a Wednesday, so the Monday of that week is before the start
    expect(run('2026-12-09', 'FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=4')).toEqual(['2026-12-09 00:00', '2026-12-11 00:00', '2026-12-14 00:00', '2026-12-16 00:00']);
  });
  it('skips weeks with an interval', () => {
    expect(run('2026-12-07', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;COUNT=3')).toEqual(['2026-12-07 00:00', '2026-12-21 00:00', '2027-01-04 00:00']);
  });
  it('depends on the week start for an interval of 2', () => {
    // Sunday 2026-12-13 with BYDAY=SU,MO: weeks starting Monday put Sunday at the end of the week
    const monday = run('2026-12-13', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO;COUNT=3;WKST=MO');
    const sunday = run('2026-12-13', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO;COUNT=3;WKST=SU');
    expect(monday).toEqual(['2026-12-13 00:00', '2026-12-21 00:00', '2026-12-27 00:00']);
    expect(sunday).toEqual(['2026-12-13 00:00', '2026-12-14 00:00', '2026-12-27 00:00']);
  });
});

describe('monthly', () => {
  it('uses the day of the month of the start', () => {
    expect(run('2026-12-15', 'FREQ=MONTHLY;COUNT=3')).toEqual(['2026-12-15 00:00', '2027-01-15 00:00', '2027-02-15 00:00']);
  });
  it('skips months that lack the day', () => {
    expect(run('2026-12-31', 'FREQ=MONTHLY;COUNT=4')).toEqual(['2026-12-31 00:00', '2027-01-31 00:00', '2027-03-31 00:00', '2027-05-31 00:00']);
  });
  it('takes days of the month, counting from the end when negative', () => {
    expect(run('2026-12-01', 'FREQ=MONTHLY;BYMONTHDAY=1,15,-1;COUNT=5')).toEqual([
      '2026-12-01 00:00',
      '2026-12-15 00:00',
      '2026-12-31 00:00',
      '2027-01-01 00:00',
      '2027-01-15 00:00',
    ]);
  });
  it('takes the nth weekday', () => {
    expect(run('2026-12-01', 'FREQ=MONTHLY;BYDAY=2TU;COUNT=3')).toEqual(['2026-12-08 00:00', '2027-01-12 00:00', '2027-02-09 00:00']);
    expect(run('2026-12-01', 'FREQ=MONTHLY;BYDAY=-1FR;COUNT=2')).toEqual(['2026-12-25 00:00', '2027-01-29 00:00']);
  });
  it('takes every such weekday of the month', () => {
    expect(run('2026-12-01', 'FREQ=MONTHLY;BYDAY=SA;COUNT=5')).toEqual(['2026-12-05 00:00', '2026-12-12 00:00', '2026-12-19 00:00', '2026-12-26 00:00', '2027-01-02 00:00']);
  });
  it('honours the interval', () => {
    expect(run('2026-12-10', 'FREQ=MONTHLY;INTERVAL=3;COUNT=3')).toEqual(['2026-12-10 00:00', '2027-03-10 00:00', '2027-06-10 00:00']);
  });
});

describe('yearly', () => {
  it('repeats on the date of the start', () => {
    expect(run('2026-12-25', 'FREQ=YEARLY;COUNT=3')).toEqual(['2026-12-25 00:00', '2027-12-25 00:00', '2028-12-25 00:00']);
  });
  it('skips a 29 February in a common year', () => {
    expect(run('2028-02-29', 'FREQ=YEARLY;COUNT=2')).toEqual(['2028-02-29 00:00', '2032-02-29 00:00']);
  });
  it('takes a month and the last Sunday', () => {
    expect(run('2026-03-01', 'FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU;COUNT=2')).toEqual(['2026-03-29 00:00', '2027-03-28 00:00']);
  });
  it('takes several months', () => {
    expect(run('2026-01-10', 'FREQ=YEARLY;BYMONTH=1,6;COUNT=3')).toEqual(['2026-01-10 00:00', '2026-06-10 00:00', '2027-01-10 00:00']);
  });
});

describe('count, exceptions and windows', () => {
  it('counts an excluded occurrence', () => {
    expect(run('2026-12-07T09:00', 'FREQ=DAILY;COUNT=4', { exceptions: ['2026-12-08T09:00'] })).toEqual(['2026-12-07 09:00', '2026-12-09 09:00', '2026-12-10 09:00']);
  });
  it('drops every occurrence on an excepted day', () => {
    expect(run('2026-12-07T09:00', 'FREQ=DAILY;COUNT=3', { exceptions: ['2026-12-09'] })).toEqual(['2026-12-07 09:00', '2026-12-08 09:00']);
  });
  it('drops an excepted date for an all day event', () => {
    expect(run('2026-12-07', 'FREQ=DAILY;COUNT=3', { exceptions: [new Date(Date.UTC(2026, 11, 8))] })).toEqual(['2026-12-07 00:00', '2026-12-09 00:00']);
  });
  it('returns only what falls in the window', () => {
    expect(run('2026-12-01T08:00', 'FREQ=DAILY', { from: '2026-12-10', to: '2026-12-13' })).toEqual(['2026-12-10 08:00', '2026-12-11 08:00', '2026-12-12 08:00']);
  });
  it('includes an occurrence that began before the window and is still going', () => {
    const got = run('2026-12-09T23:00', 'FREQ=DAILY;COUNT=3', { from: '2026-12-10T00:30', to: '2026-12-10T12:00', durationMinutes: 120 });
    expect(got).toEqual(['2026-12-09 23:00']);
  });
  it('counts occurrences before the window', () => {
    expect(run('2026-12-01', 'FREQ=DAILY;COUNT=5', { from: '2026-12-04' })).toEqual(['2026-12-04 00:00', '2026-12-05 00:00']);
  });
  it('is capped by a limit when the rule has no end', () => {
    expect(expandRecurrence({ start: '2026-12-01', rule: 'FREQ=DAILY', limit: 5 })).toHaveLength(5);
  });
  it('stops on a rule that can never match', () => {
    expect(expandRecurrence({ start: '2026-12-01', rule: 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=31' })).toEqual([]);
  });
  it('accepts a rule object and returns nothing for an unreadable start', () => {
    expect(dates(expandRecurrence({ start: '2026-12-07', rule: { freq: 'DAILY', count: 2 } }))).toEqual(['2026-12-07 00:00', '2026-12-08 00:00']);
    expect(expandRecurrence({ start: 'nope', rule: 'FREQ=DAILY' })).toEqual([]);
  });
  it('keeps wall clock time across a daylight saving change', () => {
    expect(run('2026-03-28T09:00', 'FREQ=DAILY;COUNT=3')).toEqual(['2026-03-28 09:00', '2026-03-29 09:00', '2026-03-30 09:00']);
  });
});

describe('numbers', () => {
  it('takes wall clock milliseconds for the start, the window and the exceptions', () => {
    const start = Date.UTC(2026, 11, 7, 9);
    const got = expandRecurrence({ start, rule: 'FREQ=DAILY;COUNT=4', from: start + 86_400_000, to: start + 3 * 86_400_000, exceptions: [start + 2 * 86_400_000] });
    expect(dates(got)).toEqual(['2026-12-08 09:00']);
  });
});
