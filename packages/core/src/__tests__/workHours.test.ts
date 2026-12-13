import { describe, expect, it } from 'vitest';
import {
  addWorkingMinutes,
  scheduleTimedTasks,
  snapToWorkingTime,
  workingInstant,
  workingMinutesBetween,
  workingMinutesPerDay,
  workingPosition,
  type WorkCalendar,
} from '../index.js';

const at = (s: string) => Date.parse(s + 'Z');
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16);
const cal: WorkCalendar = { workHours: { start: '09:00', end: '17:00', breaks: [{ start: '12:00', end: '13:00' }] } };

describe('working hours', () => {
  it('counts the minutes of a day', () => {
    expect(workingMinutesPerDay(cal)).toBe(420);
    expect(workingMinutesPerDay({})).toBe(1440);
  });
  it('snaps to working time', () => {
    expect(iso(snapToWorkingTime(at('2024-01-08T07:00'), 'forward', cal))).toBe('2024-01-08T09:00');
    expect(iso(snapToWorkingTime(at('2024-01-08T12:30'), 'forward', cal))).toBe('2024-01-08T13:00');
    expect(iso(snapToWorkingTime(at('2024-01-08T12:30'), 'back', cal))).toBe('2024-01-08T12:00');
    expect(iso(snapToWorkingTime(at('2024-01-08T18:00'), 'back', cal))).toBe('2024-01-08T17:00');
    expect(iso(snapToWorkingTime(at('2024-01-08T10:15'), 'forward', cal))).toBe('2024-01-08T10:15');
  });
  it('skips weekends and holidays', () => {
    // Friday 2024-01-12 is followed by Saturday and Sunday
    expect(iso(snapToWorkingTime(at('2024-01-13T10:00'), 'forward', cal))).toBe('2024-01-15T09:00');
    expect(iso(snapToWorkingTime(at('2024-01-13T10:00'), 'back', cal))).toBe('2024-01-12T17:00');
    const hol = { ...cal, holidays: ['2024-01-15'] };
    expect(iso(snapToWorkingTime(at('2024-01-13T10:00'), 'forward', hol))).toBe('2024-01-16T09:00');
  });
  it('adds minutes across a break, a night and a weekend', () => {
    expect(iso(addWorkingMinutes(at('2024-01-08T11:00'), 120, cal))).toBe('2024-01-08T14:00');
    expect(iso(addWorkingMinutes(at('2024-01-12T16:00'), 120, cal))).toBe('2024-01-15T10:00');
    expect(iso(addWorkingMinutes(at('2024-01-08T09:00'), 420, cal))).toBe('2024-01-08T17:00');
  });
  it('counts minutes between moments', () => {
    expect(workingMinutesBetween(at('2024-01-08T09:00'), at('2024-01-09T09:00'), cal)).toBe(420);
    expect(workingMinutesBetween(at('2024-01-09T09:00'), at('2024-01-08T09:00'), cal)).toBe(-420);
    expect(workingMinutesBetween(at('2024-01-08T11:00'), at('2024-01-08T14:00'), cal)).toBe(120);
  });
  it('throws a RangeError when no working day lies within range', () => {
    expect(() => addWorkingMinutes(0, 1e12, cal)).toThrow(RangeError);
    expect(() => addWorkingMinutes(0, -1e12, cal)).toThrow(RangeError);
  });
  it('round trips before 1970 too', () => {
    const ms = at('1969-12-30T10:00');
    expect(workingInstant(workingPosition(ms, cal), 'start', cal)).toBe(ms);
  });
});

describe('scheduleTimedTasks', () => {
  it('chains hour tasks across days', () => {
    const r = scheduleTimedTasks(
      [
        { id: 'a', minutes: 300, start: at('2024-01-12T09:00') },
        { id: 'b', minutes: 240 },
      ],
      [{ from: 'a', to: 'b' }],
      { calendar: cal }
    );
    const a = r.byId.get('a')!;
    const b = r.byId.get('b')!;
    expect(iso(a.start)).toBe('2024-01-12T09:00');
    expect(iso(a.finish)).toBe('2024-01-12T15:00');
    expect(iso(b.start)).toBe('2024-01-12T15:00');
    expect(iso(b.finish)).toBe('2024-01-15T11:00');
    expect(r.criticalPath).toEqual(['a', 'b']);
  });
  it('gives float to a short branch', () => {
    const r = scheduleTimedTasks(
      [
        { id: 'a', minutes: 60, start: at('2024-01-08T09:00') },
        { id: 'b', minutes: 420 },
        { id: 'c', minutes: 60 },
      ],
      [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'c' },
      ],
      { calendar: cal }
    );
    expect(r.byId.get('c')!.critical).toBe(false);
    expect(r.byId.get('c')!.totalFloat).toBe(360);
    expect(r.byId.get('b')!.critical).toBe(true);
  });
  it('honours lag in working days and constraints', () => {
    const r = scheduleTimedTasks(
      [
        { id: 'a', minutes: 60, start: at('2024-01-08T09:00') },
        { id: 'b', minutes: 60, constraint: { type: 'snet', date: at('2024-01-10T14:00') } },
        { id: 'c', minutes: 60 },
      ],
      [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'c', lag: 1 },
      ],
      { calendar: cal }
    );
    expect(iso(r.byId.get('b')!.start)).toBe('2024-01-10T14:00');
    expect(iso(r.byId.get('c')!.start)).toBe('2024-01-09T10:00');
  });
  it('reports a missed finish constraint', () => {
    const r = scheduleTimedTasks([{ id: 'a', minutes: 120, start: at('2024-01-08T16:00'), constraint: { type: 'fnlt', date: at('2024-01-08T17:00') } }], [], { calendar: cal });
    expect(r.conflicts).toHaveLength(1);
  });
});
