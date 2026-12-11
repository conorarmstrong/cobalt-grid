/** The grid's own keys that can be changed or switched off */
export type ShortcutAction =
  | 'undo'
  | 'redo'
  | 'selectAll'
  | 'find'
  | 'fillDown'
  | 'fillRight'
  | 'fillLeft'
  | 'fillUp'
  | 'startEdit'
  | 'clearCells'
  | 'contextMenu'
  | 'columnMenu';

/**
 * A key or keys for an action, written as `'Ctrl+Shift+Z'`. `false` or an empty list switches the action off.
 * Modifiers are `Ctrl`, `Cmd`, `Meta` or `Mod` (all four mean Ctrl or Cmd, as the grid always has), `Shift` and `Alt`.
 * The key is a `KeyboardEvent.key` value such as `F2`, `Delete` or `ArrowDown`, or a letter. `Space` and `Esc` are accepted.
 * The modifiers must match exactly.
 */
export type ShortcutKeys = string | string[] | false;

export type KeyboardShortcuts = Partial<Record<ShortcutAction, ShortcutKeys>>;

/** What each action uses when it is not in `keyboardShortcuts`. Listed for the docs; the grid's own handling does not read this. */
export const DEFAULT_SHORTCUTS: Record<ShortcutAction, string[]> = {
  undo: ['Mod+Z'],
  redo: ['Mod+Shift+Z', 'Mod+Y'],
  selectAll: ['Mod+A'],
  find: ['Mod+F'],
  fillDown: ['Mod+D'],
  // Off until the app sets a key, so the browser keeps Ctrl+R
  fillRight: [],
  fillLeft: [],
  fillUp: [],
  startEdit: ['Enter', 'F2'],
  clearCells: ['Delete', 'Backspace'],
  contextMenu: ['ContextMenu', 'Shift+F10'],
  columnMenu: ['Alt+ArrowDown'],
};

interface Combo {
  mod: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

const KEY_ALIASES: Record<string, string> = {
  space: ' ',
  spacebar: ' ',
  esc: 'escape',
  del: 'delete',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  return: 'enter',
  menu: 'contextmenu',
};

function parseCombo(text: string): Combo | null {
  const parts = text.split('+').map((p) => p.trim());
  // A plus sign as the key reads as an empty last part
  if (parts.length > 1 && parts[parts.length - 1] === '') parts.splice(parts.length - 1, 1, '+');
  const combo: Combo = { mod: false, shift: false, alt: false, key: '' };
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'command' || lower === 'meta' || lower === 'mod') combo.mod = true;
    else if (lower === 'shift') combo.shift = true;
    else if (lower === 'alt' || lower === 'option') combo.alt = true;
    else if (part !== '') combo.key = KEY_ALIASES[lower] ?? lower;
  }
  return combo.key ? combo : null;
}

interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

function comboMatches(c: Combo, e: KeyLike): boolean {
  return c.mod === (e.ctrlKey || e.metaKey) && c.shift === e.shiftKey && c.alt === e.altKey && c.key === e.key.toLowerCase();
}

export interface ShortcutMatcher {
  /** Whether the app has set this action, so the grid's own check must not run */
  has: (action: ShortcutAction) => boolean;
  /** Whether the key is one the app set for the action. False when it set none. */
  matches: (action: ShortcutAction, e: KeyLike) => boolean;
}

const parsedCache = new WeakMap<object, Map<ShortcutAction, Combo[]>>();

export function createShortcutMatcher(shortcuts: KeyboardShortcuts | undefined): ShortcutMatcher {
  const combos = (action: ShortcutAction): Combo[] | null => {
    if (!shortcuts || !Object.prototype.hasOwnProperty.call(shortcuts, action) || shortcuts[action] === undefined) return null;
    let cache = parsedCache.get(shortcuts);
    if (!cache) parsedCache.set(shortcuts, (cache = new Map()));
    let list = cache.get(action);
    if (!list) {
      const raw = shortcuts[action];
      const texts = raw === false || raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
      list = texts.map(parseCombo).filter((c): c is Combo => c !== null);
      cache.set(action, list);
    }
    return list;
  };
  return {
    has: (action) => combos(action) !== null,
    matches: (action, e) => combos(action)?.some((c) => comboMatches(c, e)) ?? false,
  };
}
