import type { GridEngine } from '../grid-engine.js';
import { isImeKey } from './edit-rules.js';

/**
 * A key press as the controllers read it: no DOM types, so the same rules serve the React grid and the element.
 * The renderer builds one with `toKeyDesc` and runs the handlers in the order of `KEY_STAGES`.
 */
export interface KeyDesc {
  key: string;
  code: string;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
  /** Ctrl on Windows and Linux, Meta on macOS */
  mod: boolean;
  rtl: boolean;
  target: 'body' | 'header' | 'editor' | 'slotContent' | 'popup' | 'other';
  repeat: boolean;
  /** An input method editor has the key, as for the first key of Chinese, Japanese or Korean text. Optional so a handler can build a key without it. */
  ime?: boolean;
}

export type KeyResult = 'handled' | 'pass';

/** What a key handler can reach. `view` is the renderer's view. Core does not know its type, so the renderer fills it in. */
export interface KeyContext<T, V = unknown> {
  engine: GridEngine<T>;
  view: V;
  editing: boolean;
  headerFocused: boolean;
}

export interface KeyHandler<T, V = unknown> {
  readonly id: string;
  key(k: KeyDesc, e: KeyboardEvent, ctx: KeyContext<T, V>): KeyResult;
}

/** The fields of a `KeyboardEvent` that `toKeyDesc` reads */
export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
  keyCode?: number;
  isComposing?: boolean;
}

export function toKeyDesc(e: KeyEventLike, rtl: boolean, isMac: boolean, target: KeyDesc['target']): KeyDesc {
  return {
    key: e.key,
    code: e.code,
    ctrl: e.ctrlKey,
    meta: e.metaKey,
    shift: e.shiftKey,
    alt: e.altKey,
    mod: isMac ? e.metaKey : e.ctrlKey,
    rtl,
    target,
    repeat: e.repeat,
    ime: isImeKey(e),
  };
}

/**
 * The stages a key press goes through, in order. The first handler to return `handled` wins, except at `clipboard`, which only
 * arms the copy, cut or paste and never consumes the key.
 *  1. adapter: find, sheet tools, the column select API, chrome shortcuts, in the adapter's own order
 *  2. editor: the open editor, then the edit session rules (Enter, Tab, Escape, Ctrl+Enter)
 *  3. header: header navigation, while header focus is set
 *  4. feature: keys of the feature modules, in feature order
 *  5. gesture: fill and keyboard row resize
 *  6. clipboard: Mod+C, X and V
 *  7. view: navigation and selection keys
 *  8. editStart: the key that starts an edit
 */
export const KEY_STAGES = ['adapter', 'editor', 'header', 'feature', 'gesture', 'clipboard', 'view', 'editStart'] as const;
export type KeyStage = (typeof KEY_STAGES)[number];

/** Stages a key from inside a framework's cell content may reach. Everything else belongs to the content. */
const inSlot = (stage: KeyStage): boolean => stage === 'adapter' || stage === 'clipboard';

/**
 * Runs the handlers stage by stage and returns `handled` as soon as one consumes the key. A key from a slot's own content
 * reaches only the adapter and clipboard stages, unless the content is the editor.
 */
export function runKeyChain<T, V>(
  stages: Partial<Record<KeyStage, ReadonlyArray<KeyHandler<T, V>>>>,
  k: KeyDesc,
  e: KeyboardEvent,
  ctx: KeyContext<T, V>
): KeyResult {
  for (const stage of KEY_STAGES) {
    if (k.target === 'slotContent' && !inSlot(stage)) continue;
    const handlers = stages[stage];
    if (!handlers) continue;
    for (const h of handlers) {
      const r = h.key(k, e, ctx);
      if (r === 'handled' && stage !== 'clipboard') return 'handled';
    }
  }
  return 'pass';
}
