import type React from 'react';

/** Attributes the grid hands to the outer element or to the grid element, and nothing else */
export interface PassThroughProps {
  /** An `id` for the outer element */
  id?: string;
  /** Any `data-*` attribute, put on the outer element */
  [key: `data-${string}`]: string | number | boolean | undefined;
  /** Any other attributes for the outer element. `className` and `style` are merged with the grid's own. */
  rootProps?: React.HTMLAttributes<HTMLDivElement> & { [key: `data-${string}`]: string | number | boolean | undefined };
  /** The accessible name of the grid */
  'aria-label'?: string;
  /** The id of the element that names the grid */
  'aria-labelledby'?: string;
  /** The id of the element that describes the grid */
  'aria-describedby'?: string;
}

export interface SplitProps<O> {
  /** Everything that is not an attribute: the options for the engine */
  options: O;
  /** Attributes for the outer element */
  root: Record<string, unknown>;
  /** `aria-*` attributes for the grid element */
  grid: Record<string, unknown>;
}

/**
 * Takes `id`, `data-*`, `aria-*` and `rootProps` out of the props so they do not reach the engine.
 * `aria-*` go on the grid element, which has the role. `id` and `data-*` go on the outer element.
 */
export function splitPassThrough<O extends object>(rest: O & { id?: string; rootProps?: unknown }): SplitProps<O> {
  const options: Record<string, unknown> = {};
  const root: Record<string, unknown> = {};
  const grid: Record<string, unknown> = {};
  for (const key of Object.keys(rest)) {
    const value = (rest as Record<string, unknown>)[key];
    if (key === 'rootProps') continue;
    if (key === 'id' || key.startsWith('data-')) root[key] = value;
    else if (key.startsWith('aria-')) grid[key] = value;
    else options[key] = value;
  }
  return { options: options as O, root, grid };
}
