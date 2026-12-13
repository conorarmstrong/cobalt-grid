import React from 'react';
import type { ColumnDef } from '@cobalt-grid/core';

/** What an in-place edit does. `'applied'` means the value was written. Any other word means it was not. */
export type InPlaceSet = (value: number) => 'applied' | 'unchanged' | 'refused' | 'blocked' | 'reverted';

/**
 * The value a key sets in a rating or progress cell with `editInPlace`, or undefined when the key does
 * nothing there. A progress cell keeps digits for typing a number.
 */
export function inPlaceKeyValue(col: Pick<ColumnDef, 'dataType'> & { editInPlace?: boolean; step?: number }, current: unknown, key: string): number | undefined {
  const rating = col.dataType === 'rating';
  if (!col.editInPlace || (!rating && col.dataType !== 'progress')) return undefined;
  const now = Number(current) || 0;
  const step = rating ? 1 : (col.step ?? 10);
  if (rating && /^[0-5]$/.test(key)) return Number(key);
  return key === '-' ? Math.max(0, now - step) : key === '+' || key === '=' ? Math.min(rating ? 5 : 100, now + step) : undefined;
}

/** Five stars. A click on one sets the rating to it. */
export function RatingEdit({ stars, label, onSet }: { stars: number; label: string; onSet: InPlaceSet }) {
  return (
    <span
      className="cg-rating cg-rating-edit"
      role="slider"
      data-cg-no-gesture=""
      aria-label={label}
      aria-valuemax={5}
      aria-valuenow={stars}
      onMouseDown={(e) => {
        const n = Number((e.target as HTMLElement).dataset.star);
        if (e.button !== 0 || !n) return;
        // The click sets the value and does not select the cell or start a drag selection
        e.stopPropagation();
        e.preventDefault();
        onSet(n);
      }}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= stars ? 'cg-rating-on' : 'cg-rating-off'} data-star={n}>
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
    const track = host.querySelector<HTMLElement>('.cg-progress-track') as HTMLElement;
    const fill = track.firstElementChild as HTMLElement;
    const text = host.lastElementChild as HTMLElement;
    const rtl = getComputedStyle(host).direction === 'rtl';
    const show = (x: number) => {
      const r = track.getBoundingClientRect();
      const v = r.width > 0 ? Math.round(Math.max(0, Math.min(1, (rtl ? r.right - x : x - r.left) / r.width)) * 100) : pct;
      fill.style.width = `${v}%`;
      text.textContent = `${v}%`;
      return v;
    };
    let value = show(e.clientX);
    const move = (ev: MouseEvent) => {
      value = show(ev.clientX);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      // A value that was not written goes back to what the cell holds
      if (onSet(value) !== 'applied') {
        fill.style.width = `${pct}%`;
        text.textContent = `${pct}%`;
      }
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  return (
    <span className="cg-progress cg-progress-edit" role="slider" data-cg-no-gesture="" aria-label={label} aria-valuenow={pct} onMouseDown={start}>
      <span className="cg-progress-track">
        <span className="cg-progress-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="cg-progress-label">{pct}%</span>
    </span>
  );
}
