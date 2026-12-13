import type { CellAddress } from '../types.js';
import type { KeyDesc } from './keys.js';

/** True for a key press an input method editor has taken, such as the first key of Chinese, Japanese or Korean text */
export function isImeKey(e: { key: string; keyCode?: number; isComposing?: boolean }): boolean {
  return e.key === 'Process' || e.keyCode === 229 || e.isComposing === true;
}

/** The fields of a key that decide whether it starts an edit */
export type EditKey = Pick<KeyDesc, 'key' | 'ctrl' | 'meta' | 'alt' | 'ime'>;

// ==================== how an edit starts, moves and ends ====================

/** What starts an edit with the pointer. Typing, F2 and Enter always start one. */
export type EditPointerTrigger = 'doubleClick' | 'click' | 'secondClick' | 'keyboard';
/** Where the active cell goes after Enter or Tab ends an edit */
export type EditEnterMoves = 'down' | 'right' | 'stay';
/** Where the active cell goes after an edit, as the editor asks for it. Enter gives `down` or `up`, Tab `right` or `left`. */
export type EditMove = 'down' | 'up' | 'right' | 'left' | null;

/** How the keys and the pointer start, move and end an edit. The names and values are the grid's props. */
export interface EditRules {
  editTrigger: EditPointerTrigger;
  editEnterMoves: EditEnterMoves;
  editTabMoves: EditEnterMoves;
  /** What leaving an editor with a click does. Not in row mode. */
  editBlur: 'commit' | 'cancel';
  rowMode: boolean;
}

/** The rules of a grid that sets none of the props */
export const DEFAULT_EDIT_RULES: EditRules = { editTrigger: 'doubleClick', editEnterMoves: 'down', editTabMoves: 'right', editBlur: 'commit', rowMode: false };

/** The key that opened an editor. An input method that has the key opens it empty, so the composition goes on in it. */
export type EditStart = { kind: 'key'; text: string } | { kind: 'f2' } | { kind: 'enter' };

/** Does this key, on this active cell, start an edit? Typing, F2 and Enter do, in every mode, when the cell can be edited. */
export function editStartFor(key: EditKey, editable: boolean): EditStart | null {
  if (!editable || key.ctrl || key.meta || key.alt) return null;
  if (key.key === 'F2') return { kind: 'f2' };
  if (key.key === 'Enter') return { kind: 'enter' };
  // One character, counted by code point, so an emoji or a rare CJK character starts an edit too
  if ([...key.key].length === 1) return { kind: 'key', text: key.key };
  return key.ime ? { kind: 'key', text: '' } : null;
}

/**
 * Does this pointer event start an edit? `onlySelected` is true when the click lands on the one cell that is already the only
 * one selected, which a press has to find out before it moves the selection.
 */
export function pointerStartsEdit(event: 'dblclick' | 'click', rules: Pick<EditRules, 'editTrigger'>, onlySelected: boolean): boolean {
  if (event === 'dblclick') return rules.editTrigger === 'doubleClick';
  return rules.editTrigger === 'click' || (rules.editTrigger === 'secondClick' && onlySelected);
}

/** The move the grid's settings want, for the move an editor asks for. The Enter setting remaps Enter and the Tab setting Tab. */
export function remapEditMove(move: EditMove, rules: Partial<Pick<EditRules, 'editEnterMoves' | 'editTabMoves'>>): EditMove {
  if (move === 'down' || move === 'up') {
    const to = rules.editEnterMoves ?? 'down';
    if (to === 'stay') return null;
    if (to === 'right') return move === 'down' ? 'right' : 'left';
    return move;
  }
  if (move === 'right' || move === 'left') {
    const to = rules.editTabMoves ?? 'right';
    if (to === 'stay') return null;
    if (to === 'down') return move === 'right' ? 'down' : 'up';
    return move;
  }
  return move;
}

/** Where the active cell goes after a commit with this move. It stays inside the bounds. */
export function cellAfterCommit(move: EditMove, at: CellAddress, bounds: { rows: number; cols: number }, rules: Pick<EditRules, 'editEnterMoves' | 'editTabMoves'>): CellAddress {
  const to = remapEditMove(move, rules);
  if (!to) return at;
  const row = at.rowIndex + (to === 'down' ? 1 : to === 'up' ? -1 : 0);
  const col = at.colIndex + (to === 'right' ? 1 : to === 'left' ? -1 : 0);
  return { rowIndex: Math.max(0, Math.min(bounds.rows - 1, row)), colIndex: Math.max(0, Math.min(bounds.cols - 1, col)) };
}
