// What the element says aloud about edits, selections and refused changes, and the name of the grid when `aria-labelledby` gives it.
// It loads the first time one of them happens.
import './locale-late.js';
import type { CellChangeSource, CellMutation, CellRange, GridEngine, GridRow } from '@cobalt-grid/core';
import { changeAnnouncement, selectionAnnouncement } from '@cobalt-grid/dom/announce';
import { expandAnnouncement, invalidAnnouncement } from '@cobalt-grid/dom/announce-more';
import type { Translate } from './locale.js';

/** How long a selection must hold still before its size is said */
const SELECTION_DELAY = 250;

export class Announcer<T> {
  #mark = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #ranges: unknown;
  #seq = 0;
  #elsewhere: Record<string, unknown> = {};

  /** Each is a function, since the live region exists only once the grid is drawn, and the engine and the text can be replaced */
  constructor(
    readonly live: () => HTMLElement | undefined,
    readonly engine: () => GridEngine<T>,
    readonly t: () => Translate
  ) {}

  /** Says text through the live region. The same text twice in a row still needs a change of text, so every other one ends in a zero-width space. */
  #say(text: string | null): void {
    const live = this.live();
    if (!text || !live) return;
    this.#mark++;
    live.textContent = text + (this.#mark % 2 ? '' : '​');
  }

  changes(changes: readonly CellMutation[], source: CellChangeSource): void {
    const state = this.engine().getState();
    const text = changeAnnouncement(changes, source, state.columns, this.t());
    this.#say(text && invalidAnnouncement(text, changes, source, state.validationErrors, this.t()));
  }

  /** A group, tree node or detail row opened or closed, `expanded` being what it is now */
  expanded(row: GridRow<T>, expanded: boolean): void {
    this.#say(expandAnnouncement(row, expanded, this.engine().getState().visibleColumns, this.t()));
  }


  /** Says what changed in the selection, a change the data source refused and one made elsewhere. Called when any may have changed. */
  sync(): void {
    const state = this.engine().getState();
    const t = this.t;
    if (state.selectionRanges !== this.#ranges) {
      this.#ranges = state.selectionRanges;
      clearTimeout(this.#timer);
      // A selection of one cell, or of several ranges, says nothing. The size is said once it has stopped changing, so a drag does not read out every size.
      if (selectionAnnouncement(this.#ranges as CellRange[], t())) {
        this.#timer = setTimeout(() => this.#say(selectionAnnouncement(this.engine().getState().selectionRanges as CellRange[], t())), SELECTION_DELAY);
      }
    }
    const { rejections, rejectionSeq, elsewhere } = state.pendingChanges;
    if (rejectionSeq !== this.#seq) {
      this.#seq = rejectionSeq;
      const latest = Object.values(rejections).find((r) => r.seq === rejectionSeq);
      // A refusal that says an undo was dropped reads the grid's own text
      if (latest) this.#say(t()('announceChangeRejected', { message: latest.code === 'undo_dropped' ? t()('undoDropped') : latest.message }));
    }
    for (const [k, e] of Object.entries(elsewhere)) {
      if (this.#elsewhere[k] === e) continue;
      this.#say(t()('announceChangedElsewhere', { col: state.columns.find((c) => c.key === e.colKey)?.title ?? e.colKey }));
    }
    this.#elsewhere = elsewhere;
  }
}

const ids = (host: HTMLElement): string[] => host.getAttribute('aria-labelledby')?.split(/\s+/).filter(Boolean) ?? [];

/**
 * The name of the grid. The role is inside the shadow root, where an id in the page cannot be reached, so the text of the elements
 * `aria-labelledby` names is read here and set on the grid as `aria-label`. It wins over `aria-label` while those elements have text.
 */
export function gridName(host: HTMLElement): string | undefined {
  const root = host.getRootNode() as Document | ShadowRoot;
  const text = ids(host)
    .map((id) => root.getElementById?.(id))
    .map((node) => (node?.getAttribute('aria-label') || node?.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
  return text || host.getAttribute('aria-label')?.trim() || undefined;
}

/** Calls `changed` when the text of an element that names the grid changes, or when one that was not in the page yet turns up. Returns the stop function. */
export function watchName(host: HTMLElement, changed: () => void): () => void {
  const names = ids(host);
  if (names.length === 0 || typeof MutationObserver === 'undefined') return () => undefined;
  const root = host.getRootNode() as Document | ShadowRoot;
  let stop: () => void = () => undefined;
  const watch = () => {
    stop();
    const observer = new MutationObserver(() => {
      changed();
      // An element that was not there yet may have come: look again
      if (names.every((id) => root.getElementById?.(id))) watch();
    });
    let missing = false;
    for (const id of names) {
      const node = root.getElementById?.(id);
      if (node) observer.observe(node, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label'] });
      else missing = true;
    }
    if (missing) observer.observe(root, { subtree: true, childList: true });
    stop = () => observer.disconnect();
  };
  watch();
  return () => stop();
}
