import React from 'react';
import { ICON_PATHS, type IconOverrides, type IconName } from '../components/grid/icons.js';

/** The names of the icon sets that ship. */
export const ICON_SET_NAMES = ['cobalt', 'bold', 'duotone'] as const;
export type IconSetName = (typeof ICON_SET_NAMES)[number];

interface Style {
  strokeWidth: number;
  cap: 'round' | 'butt' | 'square';
  join: 'round' | 'miter';
  /** Opacity of a fill laid under the stroke of the closed shapes in `CLOSED`. 0 is none. */
  fill: number;
}

const STYLES: Record<Exclude<IconSetName, 'cobalt'>, Style> = {
  // Heavy strokes with square ends
  bold: { strokeWidth: 2.2, cap: 'square', join: 'miter', fill: 0 },
  // Light strokes, with a tint inside closed shapes
  duotone: { strokeWidth: 1.4, cap: 'round', join: 'round', fill: 0.22 },
};

/** Icons drawn as one closed shape, which take a tint without filling a stray triangle. */
const CLOSED = new Set<string>(['filter', 'columns', 'sideBar', 'pivot']);

const names = Object.keys(ICON_PATHS) as IconName[];

function build(style: Style): IconOverrides {
  const out: IconOverrides = {};
  for (const name of names) {
    out[name] = ({ size }) => (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill={style.fill && CLOSED.has(name) ? 'currentColor' : 'none'}
        fillOpacity={style.fill && CLOSED.has(name) ? style.fill : undefined}
        stroke="currentColor"
        strokeWidth={style.strokeWidth}
        strokeLinecap={style.cap}
        strokeLinejoin={style.join}
        focusable="false"
        aria-hidden="true"
      >
        <path d={ICON_PATHS[name]} />
      </svg>
    );
  }
  return out;
}

const cache: Partial<Record<IconSetName, IconOverrides>> = {};

/**
 * The icons of a set, as the grid's `icons` prop takes them. `'cobalt'` is the built-in set and gives an empty map.
 * The map is made once per set and shared, so the same object comes back each time.
 */
export function iconSet(name: IconSetName): IconOverrides {
  if (name === 'cobalt') return {};
  if (!Object.prototype.hasOwnProperty.call(STYLES, name)) throw new Error(`Unknown icon set "${String(name)}". Use one of ${ICON_SET_NAMES.join(', ')}.`);
  return (cache[name] ??= build(STYLES[name]));
}
