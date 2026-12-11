import React from 'react';
import type { Translate } from './locale.js';

interface DateTimeBoxProps {
  /** `yyyy-mm-dd`, or `yyyy-mm-ddThh:mm` when a time is set. Empty for nothing. */
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  label: string;
  t: Translate;
  autoFocus?: boolean;
}

/** Splits `yyyy-mm-dd[Thh:mm[:ss]]` into its day and time. */
export function splitDateTime(value: string): { day: string; time: string } {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?/.exec(value);
  return m ? { day: m[1], time: m[2] ?? '' } : { day: '', time: '' };
}

/**
 * A day and an optional time of day, for the filter of a `datetime` column. With no time the
 * value names a day, and a filter on it takes in every time on that day.
 */
export function DateTimeBox({ value, onChange, invalid, label, t, autoFocus }: DateTimeBoxProps) {
  const { day, time } = splitDateTime(value);
  const join = (d: string, tm: string) => (d === '' ? '' : tm === '' ? d : `${d}T${tm}`);
  return (
    <span className="cg-datetime-box">
      <input
        className={`cg-input${invalid ? ' cg-invalid' : ''}`}
        type="date"
        value={day}
        aria-invalid={invalid ? true : undefined}
        aria-label={label}
        autoFocus={autoFocus}
        onChange={(e) => onChange(join(e.target.value, time))}
      />
      <input
        className={`cg-input${invalid ? ' cg-invalid' : ''}`}
        type="time"
        value={time}
        disabled={day === ''}
        aria-label={`${label}: ${t('filterTime')}`}
        onChange={(e) => onChange(join(day, e.target.value))}
      />
    </span>
  );
}
