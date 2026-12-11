/** Column groups with several levels, for header rows above the column names. */

/** The least a column needs to say which groups it sits in. */
export interface Grouped {
  groupHeader?: string | string[];
}

/** The groups a column sits in, outermost first. Empty when it sits in none. */
export function groupPath(col: Grouped): string[] {
  const g = col.groupHeader;
  if (g === undefined || g === '') return [];
  return (Array.isArray(g) ? g : [g]).filter((name) => typeof name === 'string' && name !== '');
}

/** How many rows of group headers these columns need. 0 when none is in a group. */
export function groupDepth(columns: Grouped[]): number {
  let depth = 0;
  for (const col of columns) depth = Math.max(depth, groupPath(col).length);
  return depth;
}

const SEP = '\u0001';

/**
 * Names the group at `level` of a path, with the groups above it, so two groups of the same name
 * under different parents differ. For one level it is the name. Empty when the path is shorter.
 */
export function groupKeyAt(path: string[], level: number): string {
  return path.length > level ? path.slice(0, level + 1).join(SEP) : '';
}

/** One cell of a group header row. */
export interface GroupBand {
  /** The group's name. Empty for a cell with no group over its columns. */
  name: string;
  /** Names the group, with those above it. See `groupKeyAt`. Empty when `name` is. */
  key: string;
  /** Row of group headers, 0 for the outermost. */
  level: number;
  /** Index of the first column it covers. */
  start: number;
  /** Number of columns it covers. */
  span: number;
}

/**
 * The cells of group header row `level`: runs of neighbouring columns that share the group at
 * that level and all those above it. A column in no group at this level gets an empty cell, and
 * neighbours alike share one. A run never crosses a change of `zone`, so a pinned group does not
 * join the columns beside it. `zoneOf` takes a column index.
 */
export function groupBands(columns: Grouped[], level: number, zoneOf: (index: number) => number = () => 0): GroupBand[] {
  const bands: GroupBand[] = [];
  let lastKey = '';
  let lastPath = '';
  let lastZone = -1;
  columns.forEach((col, i) => {
    const path = groupPath(col);
    const key = groupKeyAt(path, level);
    // Empty cells join when the groups above them match as well
    const whole = key === '' ? path.join(SEP) : key;
    const zone = zoneOf(i);
    const last = bands[bands.length - 1];
    if (last && zone === lastZone && key === lastKey && whole === lastPath) {
      last.span++;
    } else {
      bands.push({ name: key === '' ? '' : path[level], key, level, start: i, span: 1 });
    }
    lastKey = key;
    lastPath = whole;
    lastZone = zone;
  });
  return bands;
}

/**
 * The keys of the columns under a group, for collapsing it. `all` is every column, not only the
 * visible ones, so a group with hidden columns keeps them with it.
 */
export function columnsInGroup<C extends Grouped & { key: string }>(all: C[], key: string, level: number): string[] {
  const out: string[] = [];
  for (const col of all) if (groupKeyAt(groupPath(col), level) === key) out.push(col.key);
  return out;
}
