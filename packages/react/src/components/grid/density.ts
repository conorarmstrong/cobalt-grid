import { useCallback, useState } from 'react';

export type GridDensity = 'compact' | 'standard' | 'comfortable';

export interface CobaltGridDensityProps {
  /** Row height scale. `'compact'` is 75% of the row height, `'comfortable'` 125%. Controlled when set: change it from `onDensityChange`. */
  density?: GridDensity;
  /** The density to start at when `density` is not set. Defaults to `'standard'`. */
  defaultDensity?: GridDensity;
  /** Fired when a user picks another density with the toolbar button */
  onDensityChange?: (density: GridDensity) => void;
  /** Add a toolbar button that steps through the densities */
  showDensityToggle?: boolean;
}

const ORDER: GridDensity[] = ['standard', 'compact', 'comfortable'];
const FACTOR: Record<GridDensity, number> = { compact: 0.75, standard: 1, comfortable: 1.25 };

/** A row height at a density. Standard returns the height as it is. */
export function densityRowHeight(height: number, density: GridDensity): number {
  return density === 'standard' ? height : Math.max(16, Math.round(height * FACTOR[density]));
}

/** The density in use, and a function that steps to the next one. */
export function useDensity(props: CobaltGridDensityProps): { density: GridDensity; next: () => GridDensity } {
  const [own, setOwn] = useState<GridDensity>(props.defaultDensity ?? 'standard');
  const density = props.density ?? own;
  const next = useCallback(() => {
    const to = ORDER[(ORDER.indexOf(density) + 1) % ORDER.length];
    setOwn(to);
    props.onDensityChange?.(to);
    return to;
    // `props` is read when the button is pressed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [density, props.onDensityChange]);
  return { density, next };
}
