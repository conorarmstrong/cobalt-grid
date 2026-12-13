import React from 'react';
import type { ColumnDef } from '@cobalt-grid/core';

/** What an in-place edit does. `'applied'` means the value was written. Any other word means it was not. */
export type InPlaceSet = (value: number) => 'applied' | 'unchanged' | 'refused' | 'blocked' | 'reverted';

/** The value a key sets in a rating or progress cell with `editInPlace`, or undefined when the key does nothing there. */
export function inPlaceKeyValue(col: Pick<ColumnDef<unknown>, 'dataType'> & { step?: number }, current: unknown, key: string): number | undefined {
  const rating = col.dataType === 'rating';
  const max = rating ? 5 : 100;
  const now = Number(current) || 0;
  const step = rating ? 1 : (col.step ?? 10);
  // Digits set a rating. A progress cell keeps them for typing a number.
  if (rating && /^[0-5]$/.test(key)) return Number(key);
  if (key === '+' || key === '=') return Math.min(max, now + step);
  if (key === '-') return Math.max(0, now - step);
  return undefined;
}

/** Five stars. A click on one sets the rating to it. */
export function RatingEdit({ stars, label, valueText, onSet }: { stars: number; label: string; valueText: string; onSet: InPlaceSet }) {
  return (
    <span className="cg-rating cg-rating-edit" role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={5} aria-valuenow={stars} aria-valuetext={valueText}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={n <= stars ? 'cg-rating-on' : 'cg-rating-off'}
          data-star={n}
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            // The click sets the value and does not select the cell or start a drag selection
            e.stopPropagation();
            e.preventDefault();
            onSet(n);
          }}
        >
          ★
        </span>
      ))}
    </span>
  );
}

/** A progress bar. A click sets the value where it lands. A drag shows the value and writes it on release. */
export function ProgressEdit({ pct, label, onSet }: { pct: number; label: string; onSet: InPlaceSet }) {
  const start = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const host = e.currentTarget;
    const track = host.querySelector<HTMLElement>('.cg-progress-track');
    const fill = host.querySelector<HTMLElement>('.cg-progress-fill');
    const text = host.querySelector<HTMLElement>('.cg-progress-label');
    if (!track || !fill) return;
    const rtl = getComputedStyle(host).direction === 'rtl';
    const at = (x: number) => {
      const r = track.getBoundingClientRect();
      if (r.width <= 0) return pct;
      const along = rtl ? r.right - x : x - r.left;
      return Math.round(Math.max(0, Math.min(1, along / r.width)) * 100);
    };
    let value = at(e.clientX);
    const show = (v: number) => {
      fill.style.width = `${v}%`;
      if (text) text.textContent = `${v}%`;
    };
    show(value);
    const move = (ev: MouseEvent) => {
      value = at(ev.clientX);
      show(value);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      // A value that was not written goes back to what the cell holds
      if (onSet(value) !== 'applied') show(pct);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  return (
    <span
      className="cg-progress cg-progress-edit"
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      onMouseDown={start}
    >
      <span className="cg-progress-track">
        <span className="cg-progress-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="cg-progress-label">{pct}%</span>
    </span>
  );
}
