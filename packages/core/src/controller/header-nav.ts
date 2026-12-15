/**
 * The rows a keyboard user can reach above the body, top to bottom. `band` is the outermost row of
 * group headers, and `band1`, `band2` and so on are the rows under it.
 */
export type HeaderLevel = 'band' | `band${number}` | 'header' | 'filter';

/** The level name of group header row `level`, where 0 is the outermost. */
export const bandLevelName = (level: number): HeaderLevel => (level === 0 ? 'band' : `band${level}`);

/** The row of group headers a level names, or null when it is not one. */
export const bandLevelOf = (level: HeaderLevel): number | null =>
  level === 'band' ? 0 : level.startsWith('band') ? Number(level.slice(4)) : null;

/** Pixels added or removed by one Alt + Shift + Left or Right press. */
export const RESIZE_STEP = 10;

/**
 * The header button a key moves to, from the button `from` among the `tools` of one header cell. Left and Right
 * follow the screen, so `rtl` turns them round. Null when the key does not move between buttons.
 */
export function headerToolTarget<E>(tools: E[], from: E, key: string, rtl: boolean): E | null {
  const at = tools.indexOf(from);
  if (at < 0) return null;
  if (key === 'Home') return tools[0];
  if (key === 'End') return tools[tools.length - 1];
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  return tools[at + ((key === 'ArrowRight') !== rtl ? 1 : -1)] ?? null;
}

/** Where header focus sits, as a column index in the current layout. */
export interface HeaderFocusTarget {
  level: HeaderLevel;
  ci: number;
}

/** What header navigation needs to know about the columns on screen. */
export interface HeaderNavLayout {
  /** Column keys in column order */
  keys: string[];
  /** How many rows of group headers there are */
  bandRows: number;
  /** Column index where each band of group header row `row` starts. Bands never cross a pinned zone. */
  bandStarts: (row: number) => number[];
}

/** The levels keyboard focus can reach, top to bottom */
export function headerLevels(bandRows: number, floatingFilters: boolean): HeaderLevel[] {
  return [
    ...Array.from({ length: bandRows }, (_, level) => bandLevelName(level)),
    'header',
    ...(floatingFilters ? (['filter'] as const) : []),
  ];
}

/** What `HeaderNav.move` did: `tab` leaves the grid, `select` hands focus to the first body row at that column. */
export type HeaderMove = 'swallow' | 'tab' | { select: number };

/**
 * Keyboard movement in the rows above the body. Focus is stored by column key, so it follows a column
 * that moves. The grid keeps DOM focus. The adapter draws the focus ring and points
 * `aria-activedescendant` at the cell.
 */
export class HeaderNav {
  #focus: { level: HeaderLevel; key: string } | null = null;

  #changed: () => void;

  /** `changed` runs after focus is set or cleared */
  constructor(changed: () => void = () => undefined) {
    this.#changed = changed;
  }

  public get focus(): { level: HeaderLevel; key: string } | null {
    return this.#focus;
  }

  public set(level: HeaderLevel, key: string): void {
    this.#focus = { level, key };
    this.#changed();
  }

  /** Hands focus back to the body cells. */
  public clear(): void {
    if (!this.#focus) return;
    this.#focus = null;
    this.#changed();
  }

  /** Where focus is now, or null when the body has it. */
  public target(layout: HeaderNavLayout, levels: HeaderLevel[]): HeaderFocusTarget | null {
    const f = this.#focus;
    if (!f) return null;
    let ci = layout.keys.indexOf(f.key);
    if (ci < 0 || !levels.includes(f.level)) return null;
    // The focused column may no longer start its band after a move, so use the band's start
    const band = bandLevelOf(f.level);
    if (band !== null) ci = bandStartAt(layout, band, ci);
    return { level: f.level, ci };
  }

  /**
   * Arrows, Home, End, Escape and Tab while a header cell has focus. `dir` is 1 for the key that
   * moves right and -1 for left, from `columnStepForKey`. Returns null for any other key.
   */
  public move(key: string, dir: number, target: HeaderFocusTarget, layout: HeaderNavLayout, levels: HeaderLevel[], hasRows: boolean): HeaderMove | null {
    const band = bandLevelOf(target.level);
    const starts = band !== null ? layout.bandStarts(band) : null;
    const { keys } = layout;
    const goTo = (ci: number) => {
      if (keys[ci] !== undefined) this.set(target.level, keys[ci]);
    };
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        if (starts) goTo(starts[starts.indexOf(target.ci) + dir] ?? target.ci);
        else goTo(Math.max(0, Math.min(keys.length - 1, target.ci + dir)));
        return 'swallow';
      case 'Home':
        goTo(starts ? starts[0] : 0);
        return 'swallow';
      case 'End':
        goTo(starts ? starts[starts.length - 1] : keys.length - 1);
        return 'swallow';
      case 'ArrowUp': {
        const level = levels[Math.max(0, levels.indexOf(target.level) - 1)];
        const up = bandLevelOf(level);
        const at = up !== null ? bandStartAt(layout, up, target.ci) : target.ci;
        this.set(level, keys[at]);
        return 'swallow';
      }
      case 'ArrowDown': {
        const i = levels.indexOf(target.level);
        if (i < levels.length - 1) this.set(levels[i + 1], keys[target.ci]);
        else if (hasRows) {
          this.clear();
          return { select: target.ci };
        }
        return 'swallow';
      }
      case 'Escape':
        this.clear();
        return 'swallow';
      case 'Tab':
        this.clear();
        return 'tab';
      default:
        return null;
    }
  }
}

/** The column where the band that holds `ci` starts */
function bandStartAt(layout: HeaderNavLayout, row: number, ci: number): number {
  let at = 0;
  for (const x of layout.bandStarts(row)) if (x <= ci) at = x;
  return at;
}
