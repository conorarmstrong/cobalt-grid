import type { KeyDesc } from './keys.js';

/** The fields of a key that decide whether it starts an edit */
export type EditKey = Pick<KeyDesc, 'key' | 'ctrl' | 'meta' | 'alt' | 'ime'>;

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
