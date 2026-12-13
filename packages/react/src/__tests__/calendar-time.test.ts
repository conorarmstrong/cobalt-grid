import { describe, expect, it } from 'vitest';
import { formatLike, hasTime, layoutLanes, occurrencesIn, snapToSlot, spanOf } from '../components/calendarTime';

const ms = (s: string) => Date.parse(`${s}Z`.replace(/Z+$/, 'Z'));
const row = (id: string, data: Record<string, unknown>) => ({ id, data });
const F = { dateField: 's', endField: 'e', recurrenceField: 'r', exceptionField: 'x' };

describe('hasTime', () => {
  it('tells a date from a date and time', () => {
    expect(hasTime('2026-12-07')).toBe(false);
    expect(hasTime('2026-12-07T09:30')).toBe(true);
    expect(hasTime('2026-12-07 09:30')).toBe(true);
    expect(hasTime(new Date(2026, 11, 7))).toBe(false);
    expect(hasTime(new Date(2026, 11, 7, 9))).toBe(true);
    expect(hasTime('nope')).toBe(false);
  });
});

describe('formatLike', () => {
  const at = ms('2026-12-08T10:15');
  it('keeps the shape of a string', () => {
    expect(formatLike('2026-12-07T09:00', at)).toBe('2026-12-08T10:15');
    expect(formatLike('2026-12-07 09:00:30', at)).toBe('2026-12-08 10:15:00');
    expect(formatLike('2026-12-07', at)).toBe('2026-12-08T10:15');
    expect(formatLike('2026-12-07', ms('2026-12-08T00:00'))).toBe('2026-12-08');
  });
  it('keeps a Date a Date, on the same clock', () => {
    const out = formatLike(new Date(2026, 11, 7, 9), at) as Date;
    expect(out).toBeInstanceOf(Date);
    expect([out.getFullYear(), out.getMonth(), out.getDate(), out.getHours(), out.getMinutes()]).toEqual([2026, 11, 8, 10, 15]);
  });
});

describe('spanOf', () => {
  it('gives a timed event its end, or a default length', () => {
    expect(spanOf({ s: '2026-12-07T09:00', e: '2026-12-07T10:30' }, F, 60)).toEqual({ startMs: ms('2026-12-07T09:00'), endMs: ms('2026-12-07T10:30'), allDay: false });
    expect(spanOf({ s: '2026-12-07T09:00' }, F, 45)!.endMs).toBe(ms('2026-12-07T09:45'));
    expect(spanOf({ s: '2026-12-07T09:00', e: '2026-12-07T08:00' }, F, 60)!.endMs).toBe(ms('2026-12-07T10:00'));
  });
  it('covers every day of an all day event', () => {
    expect(spanOf({ s: '2026-12-07', e: '2026-12-09' }, F, 60)).toEqual({ startMs: ms('2026-12-07T00:00'), endMs: ms('2026-12-10T00:00'), allDay: true });
    expect(spanOf({ s: '2026-12-07' }, F, 60)!.endMs).toBe(ms('2026-12-08T00:00'));
  });
  it('is null for no date', () => {
    expect(spanOf({ s: '' }, F, 60)).toBeNull();
  });
});

describe('occurrencesIn', () => {
  it('lists only events that overlap the window', () => {
    const rows = [row('in', { s: '2026-12-08T09:00', e: '2026-12-08T10:00' }), row('out', { s: '2026-12-20T09:00' }), row('none', { s: '' })];
    const got = occurrencesIn(rows, F, ms('2026-12-07T00:00'), ms('2026-12-14T00:00'));
    expect(got.map((o) => o.row.id)).toEqual(['in']);
  });
  it('expands a repeating event with its exceptions', () => {
    const rows = [row('r', { s: '2026-12-07T09:00', e: '2026-12-07T10:00', r: 'FREQ=DAILY;COUNT=5', x: ['2026-12-09T09:00'] })];
    const got = occurrencesIn(rows, F, ms('2026-12-07T00:00'), ms('2026-12-14T00:00'));
    expect(got.map((o) => new Date(o.startMs).toISOString().slice(5, 16))).toEqual(['12-07T09:00', '12-08T09:00', '12-10T09:00', '12-11T09:00']);
    expect(got.every((o) => o.recurring && o.endMs - o.startMs === 3_600_000)).toBe(true);
    expect(got[1].rowStartMs).toBe(ms('2026-12-07T09:00'));
  });
  it('reads exceptions written as text', () => {
    const rows = [row('r', { s: '2026-12-07T09:00', r: 'FREQ=DAILY;COUNT=3', x: '2026-12-08T09:00, 2026-12-09T09:00' })];
    expect(occurrencesIn(rows, F, ms('2026-12-01T00:00'), ms('2026-12-31T00:00'))).toHaveLength(1);
  });
  it('shows a repeating event that began before the window and runs into it', () => {
    const rows = [row('r', { s: '2026-12-06T22:00', e: '2026-12-07T02:00', r: 'FREQ=DAILY;COUNT=3' })];
    const got = occurrencesIn(rows, F, ms('2026-12-07T00:00'), ms('2026-12-07T12:00'));
    expect(got).toHaveLength(1);
    expect(got[0].startMs).toBe(ms('2026-12-06T22:00'));
  });
  it('keeps an event whose rule cannot be read as a single one', () => {
    const rows = [row('r', { s: '2026-12-07T09:00', r: 'nonsense' })];
    const got = occurrencesIn(rows, F, ms('2026-12-01T00:00'), ms('2026-12-31T00:00'));
    expect(got).toHaveLength(1);
    expect(got[0].recurring).toBe(false);
  });
});

describe('layoutLanes', () => {
  it('puts overlapping events side by side', () => {
    const lanes = layoutLanes([
      { start: 0, end: 60 },
      { start: 30, end: 90 },
      { start: 60, end: 120 },
    ]);
    expect(lanes).toEqual([
      { lane: 0, lanes: 2 },
      { lane: 1, lanes: 2 },
      { lane: 0, lanes: 2 },
    ]);
  });
  it('gives a lone event the whole width, and starts again after a gap', () => {
    expect(layoutLanes([{ start: 0, end: 30 }, { start: 30, end: 60 }, { start: 100, end: 160 }, { start: 110, end: 130 }, { start: 120, end: 140 }])).toEqual([
      { lane: 0, lanes: 1 },
      { lane: 0, lanes: 1 },
      { lane: 0, lanes: 3 },
      { lane: 1, lanes: 3 },
      { lane: 2, lanes: 3 },
    ]);
  });
});

describe('snapToSlot', () => {
  it('rounds to the nearest slot', () => {
    expect(snapToSlot(ms('2026-12-07T09:14'), 30)).toBe(ms('2026-12-07T09:00'));
    expect(snapToSlot(ms('2026-12-07T09:16'), 30)).toBe(ms('2026-12-07T09:30'));
    expect(snapToSlot(ms('2026-12-07T09:08'), 15)).toBe(ms('2026-12-07T09:15'));
  });
});
