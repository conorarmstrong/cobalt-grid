import { describe, expect, it } from 'vitest';
import { expandRecurrence } from '@cobalt-grid/core';
import { planOccurrenceChange, planOccurrenceDelete, type SeriesFields } from '../components/recurringEdit';

const at = (s: string) => Date.parse(`${s}Z`);
const fields: SeriesFields = { dateField: 'start', endField: 'end', recurrenceField: 'rule', exceptionField: 'skip' };
const series = { id: 'r', title: 'Sync', start: '2026-12-07T10:00', end: '2026-12-07T11:00', rule: 'FREQ=WEEKLY;COUNT=5', skip: ['2026-12-28T10:00'] };
const occ = (s: string) => ({ startMs: at(s), allDay: false, rowStartMs: at('2026-12-07T10:00'), rowEndMs: at('2026-12-07T11:00') });

describe('planOccurrenceChange', () => {
  it('leaves one occurrence out and detaches a copy with the change', () => {
    const plan = planOccurrenceChange(series, fields, occ('2026-12-14T10:00'), { startMs: at('2026-12-14T15:00'), endMs: at('2026-12-14T16:00') }, 'one')!;
    expect(plan.edit).toEqual({ skip: ['2026-12-28T10:00', '2026-12-14T10:00'] });
    expect(plan.create).toMatchObject({ title: 'Sync', start: '2026-12-14T15:00', end: '2026-12-14T16:00' });
    expect(plan.create).not.toHaveProperty('rule');
    expect(plan.create).not.toHaveProperty('skip');
  });
  it('keeps a comma separated exception list as text', () => {
    const plan = planOccurrenceChange({ ...series, skip: '2026-12-28T10:00' }, fields, occ('2026-12-14T10:00'), { startMs: at('2026-12-14T15:00'), endMs: at('2026-12-14T16:00') }, 'one')!;
    expect(plan.edit).toEqual({ skip: '2026-12-28T10:00,2026-12-14T10:00' });
  });
  it('ends the series before the occurrence and starts a new one with the rest of the count', () => {
    const plan = planOccurrenceChange(series, fields, occ('2026-12-21T10:00'), { startMs: at('2026-12-21T12:00'), endMs: at('2026-12-21T13:00') }, 'following')!;
    expect(plan.edit!.rule).toMatch(/^FREQ=WEEKLY;UNTIL=20261221T095959$/);
    expect(plan.edit!.skip).toEqual([]);
    expect(plan.create).toMatchObject({ start: '2026-12-21T12:00', end: '2026-12-21T13:00', rule: 'FREQ=WEEKLY;COUNT=3', skip: ['2026-12-28T12:00'] });
    // Together they hold the occurrences the series did, minus the one skipped, with the later ones moved
    const first = expandRecurrence({ start: at(series.start), rule: String(plan.edit!.rule), durationMinutes: 60 });
    const rest = expandRecurrence({ start: at('2026-12-21T12:00'), rule: String(plan.create!.rule), exceptions: plan.create!.skip as string[], durationMinutes: 60 });
    expect(first).toHaveLength(2);
    expect(rest).toHaveLength(2);
  });
  it('is a change to the whole series at the first occurrence', () => {
    expect(planOccurrenceChange(series, fields, occ('2026-12-07T10:00'), { startMs: at('2026-12-07T12:00'), endMs: at('2026-12-07T13:00') }, 'following')).toBeNull();
  });
  it('carries other changes to the new row', () => {
    const plan = planOccurrenceChange(series, fields, occ('2026-12-14T10:00'), { startMs: at('2026-12-14T10:00'), endMs: at('2026-12-14T11:00'), extra: { who: 'Bob' } }, 'one')!;
    expect(plan.create).toMatchObject({ who: 'Bob' });
  });
  it('writes an all day occurrence by its last day', () => {
    const allDay = { id: 'r', title: 'Off', start: '2026-12-07', end: '2026-12-08', rule: 'FREQ=WEEKLY', skip: [] };
    const o = { startMs: at('2026-12-14T00:00'), allDay: true, rowStartMs: at('2026-12-07T00:00'), rowEndMs: at('2026-12-09T00:00') };
    const plan = planOccurrenceChange(allDay, fields, o, { startMs: at('2026-12-15T00:00'), endMs: at('2026-12-17T00:00') }, 'one')!;
    expect(plan.edit).toEqual({ skip: ['2026-12-14'] });
    expect(plan.create).toMatchObject({ start: '2026-12-15', end: '2026-12-16' });
  });
});

describe('planOccurrenceDelete', () => {
  it('adds an exception for one', () => {
    expect(planOccurrenceDelete(series, fields, occ('2026-12-14T10:00'), 'one')).toEqual({ edit: { skip: ['2026-12-28T10:00', '2026-12-14T10:00'] } });
  });
  it('ends the series for the following ones and keeps earlier exceptions only', () => {
    const plan = planOccurrenceDelete({ ...series, skip: ['2026-12-14T10:00', '2026-12-28T10:00'] }, fields, occ('2026-12-21T10:00'), 'following');
    expect(plan.edit).toEqual({ rule: 'FREQ=WEEKLY;UNTIL=20261221T095959', skip: ['2026-12-14T10:00'] });
  });
  it('removes the row from its first occurrence on', () => {
    expect(planOccurrenceDelete(series, fields, occ('2026-12-07T10:00'), 'following')).toEqual({ remove: true });
  });
});
