// What the grid says when a group, tree or detail row opens or closes, when a page turns and when an edit that was kept is invalid.
// It loads when a grid mounts, so the first load carries only the call to it. A row or a page is said from the change in the grid's state, whichever way it was made.
import type { CellChangeSource, CellMutation, GridEngine, GridState, RowId, ValidationResult } from '@cobalt-grid/core';
import { expandAnnouncement, invalidAnnouncement, pageAnnouncement } from '@cobalt-grid/dom/announce-more';
import type { Translate } from './locale.js';


type Flags = Readonly<Record<string, boolean>>;

/**
 * The key that one change of `now` opened or closed, or undefined. A change of several says nothing, unless one of them opened and
 * the others closed, as an accordion does.
 */
function toggledKey(was: Flags | undefined, now: Flags | undefined): string | undefined {
  const changed = Object.keys(now ?? {}).filter((k) => was?.[k] !== now![k]);
  const opened = changed.filter((k) => now![k]);
  return changed.length === 1 ? changed[0] : opened.length === 1 ? opened[0] : undefined;
}

/** What `toggledRow` compares. The grid's state is changed in place, so what was is kept apart from it. */
interface Open {
  groups: Flags | undefined;
  nodes: Flags | undefined;
  masters: ReadonlySet<RowId>;
}

const openOf = <T>(s: GridState<T>): Open => ({ groups: s.grouping.expandedGroups, nodes: s.treeData.expandedIds, masters: s.expandedMasterRows });

/** The row a change of state opened or closed, with what it is now */
function toggledRow<T>(was: Open, now: GridState<T>): { row: GridState<T>['processedRows'][number]; expanded: boolean } | undefined {
  const found = (match: (r: GridState<T>['processedRows'][number]) => boolean, expanded: boolean | undefined) => {
    const row = expanded === undefined ? undefined : now.processedRows.find(match);
    return row && { row, expanded: expanded as boolean };
  };
  const group = toggledKey(was.groups, now.grouping.expandedGroups);
  if (group !== undefined) return found((r) => r.kind === 'group' && r.groupKey === group, now.grouping.expandedGroups[group]);
  const node = toggledKey(was.nodes, now.treeData.expandedIds);
  if (node !== undefined) return found((r) => String(r.groupKey ?? r.id) === node, now.treeData.expandedIds?.[node]);
  if (was.masters === now.expandedMasterRows) return undefined;
  const changed = [...now.expandedMasterRows].filter((id) => !was.masters.has(id)).concat([...was.masters].filter((id) => !now.expandedMasterRows.has(id)));
  return changed.length === 1 ? found((r) => r.id === changed[0] && r.kind !== 'group', now.expandedMasterRows.has(changed[0])) : undefined;
}

/** How long a page must hold still before it is said, as the selection waits in `@cobalt-grid/dom/announce` */
const PAGE_DELAY = 250;

/** Whether the strings of the parts have arrived, which an invalid edit needs */
let stringsIn = false;

/** What an edit that was kept says: its text, then the message of the error it left when it left one. It says only the text before the strings have arrived. */
export function amendEdit(text: string, changes: CellMutation[], source: CellChangeSource, errors: Readonly<Record<string, ValidationResult>>, t: Translate): string {
  return stringsIn ? invalidAnnouncement(text, changes, source, errors, t) : text;
}

/** Whether the grid has anything this says, which is when the strings that only the parts show are needed */
const wanted = <T>(s: GridState<T>): boolean =>
  s.grouping.columns.length > 0 || s.treeData.enabled || s.masterDetail.enabled || s.pagination.enabled || s.columns.some((c) => c.validators?.length);

/**
 * Says a row that opened or closed, and a page that turned once the changes stop. A change of the number of pages is the data
 * changing, so it says nothing. The strings it says are fetched when the grid first has something it says, and `amendEdit` then
 * gives an edit the message of its error. Returns the function that stops it.
 */
export function attach<T>(
  engine: GridEngine<T>,
  say: (text: string) => void,
  t: { current: Translate }
): () => void {
  let was = openOf(engine.getState());
  let page = engine.getState().pagination.pageIndex;
  let count = engine.getState().pageCount;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let strings: Promise<unknown> | undefined;
  const fetchStrings = (s: GridState<T>) => {
    if (!strings && wanted(s)) strings = import('./localeWith.js').then((m) => m.loadLocaleText()).then(() => void (stringsIn = true));
  };
  fetchStrings(engine.getState());
  const off = engine.subscribe((now) => {
    fetchStrings(now);
    const toggled = toggledRow(was, now);
    was = openOf(now);
    if (toggled) void strings?.then(() => say(expandAnnouncement(toggled.row, toggled.expanded, now.visibleColumns, t.current)));
    const { pageIndex } = now.pagination;
    const turned = now.pagination.enabled && page !== pageIndex && count === now.pageCount;
    page = pageIndex;
    count = now.pageCount;
    if (turned) {
      clearTimeout(timer);
      timer = setTimeout(() => void strings?.then(() => say(pageAnnouncement(pageIndex, now.pageCount, t.current))), PAGE_DELAY);
    }
  });
  return () => {
    off();
    clearTimeout(timer);
  };
}
