import type React from 'react';
import type { MenuEntry } from './menuTree.js';

/** What the group header options are given for one group header cell. */
export interface GroupHeaderParams {
  /** The name shown: the user's rename if there is one, else the column's `groupHeader` name */
  name: string;
  /** Names the group and its parents, to key `names` and the collapsed state */
  key: string;
  /** The row of group headers: 0 is the outermost */
  level: number;
  /** The group has more than one column, so it can close */
  collapsible: boolean;
  collapsed: boolean;
  /** Close or open the group */
  toggle: () => void;
}

/** What a custom group header is given. */
export interface GroupHeaderRenderParams extends GroupHeaderParams {
  /** The grid's open and close arrow, ready to place. Null when the group cannot close. */
  chevron: React.ReactNode;
}

/** The look and behaviour of the group headers. See the `groupHeaders` prop. */
export interface GroupHeaderOptions {
  /** Draws the content of a group header cell in place of the name and arrow. A click, the right-click and the keyboard stay with the cell. */
  render?: (params: GroupHeaderRenderParams) => React.ReactNode;
  /** An icon drawn before the name. Ignored when `render` is set. */
  icon?: (params: GroupHeaderParams) => React.ReactNode;
  /** Double click, or F2 on a focused group header, edits the name. Enter keeps it, Escape leaves it, and an empty name restores the original. */
  rename?: boolean;
  /** The names users gave, by group key. Set it to own them. Left out, the grid keeps them. */
  names?: Record<string, string>;
  /** A user renamed a group */
  onRename?: (event: { key: string; level: number; name: string; previousName: string }) => void;
  /** A click on a group header. A click on a button or link you draw is not reported. */
  onClick?: (params: GroupHeaderParams, event: React.MouseEvent) => void;
  /** A right click on a group header. Open your own menu here. */
  onContextMenu?: (params: GroupHeaderParams, event: React.MouseEvent) => void;
  /**
   * A menu for the right click: Collapse or Expand group, Autosize group columns, Hide group columns and, with `rename`,
   * Group name. `true` shows the built-in entries. A function gets them, with a `key` on each, and returns the whole list.
   * `onContextMenu` still runs first.
   */
  menu?: boolean | ((params: GroupHeaderParams, defaults: MenuEntry[]) => MenuEntry[]);
}
