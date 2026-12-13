import React, { useMemo } from 'react';
import { colourScaleDomain, colourScaleGradient, isColourScale, type ColourScale, type ColourScaleDomain } from '@cobalt-grid/core';

export interface ColourScaleLegendProps {
  scale: ColourScale;
  /** The numbers the scale runs between. Give this, or `values`. */
  domain?: ColourScaleDomain;
  /** The column's values, from which the domain is worked out as the grid does. Used when `domain` is not given. */
  values?: Iterable<unknown>;
  /** How a number is written on the key. Default: the number as it is. */
  format?: (value: number) => string;
  /** A title above the bar */
  label?: string;
  /** The text a screen reader gets for the key. Default: the numbers it runs between. */
  ariaLabel?: string;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * A key for a colour scale: a bar that blends its colours, with the lowest number, the middle one of a
 * three-colour scale, and the highest underneath. It draws nothing when the scale cannot be read or
 * there are no numbers to run it over.
 */
export function ColourScaleLegend({ scale, domain, values, format, label, ariaLabel, className, style }: ColourScaleLegendProps) {
  const found = useMemo(() => domain ?? (values && isColourScale(scale) ? colourScaleDomain(scale, values) : null), [domain, values, scale]);
  if (!found || !isColourScale(scale)) return null;
  const show = format ?? ((n: number) => String(Number(n.toPrecision(12))));
  const texts = [show(found.min), ...(found.mid !== undefined && scale.colours.length === 3 ? [show(found.mid)] : []), show(found.max)];
  return (
    <div
      className={className ? `cg-colour-legend ${className}` : 'cg-colour-legend'}
      role="img"
      aria-label={ariaLabel ?? (label ? `${label}: ${texts.join(', ')}` : texts.join(', '))}
      style={{ display: 'inline-flex', flexDirection: 'column', gap: 2, minWidth: 120, font: 'inherit', ...style }}
    >
      {label && (
        <span aria-hidden="true" style={{ fontSize: '0.85em' }}>
          {label}
        </span>
      )}
      <span aria-hidden="true" style={{ display: 'block', height: 10, borderRadius: 2, background: colourScaleGradient(scale) }} />
      <span aria-hidden="true" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85em', fontVariantNumeric: 'tabular-nums' }}>
        {texts.map((text, i) => (
          <span key={i}>{text}</span>
        ))}
      </span>
    </div>
  );
}
