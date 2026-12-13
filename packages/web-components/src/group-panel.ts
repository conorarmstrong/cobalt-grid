import type { GridState } from '@cobalt-grid/core';
import { canGroupColumn } from '@cobalt-grid/core/internal';
import type { GridContext } from './context.js';
import { el } from './dom.js';

/** The column being dragged, shared by the header and the places a column can be dropped. */
export interface DragState {
  /** Key of the column being dragged */
  key: string | null;
}

/** The strip above the grid where a column header is dropped to group by it. */
export class GroupPanel<T extends Record<string, unknown>> {
  public readonly el = el('div', 'gpanel', { role: 'group' });
  #key = '';

  #ctx: GridContext<T>;

  constructor(ctx: GridContext<T>, drag: DragState) {
    this.#ctx = ctx;
    const node = this.el;
    node.addEventListener('dragover', (e) => {
      if (!drag.key) return;
      e.preventDefault();
      node.classList.add('over');
    });
    node.addEventListener('dragleave', () => node.classList.remove('over'));
    node.addEventListener('drop', (e) => {
      e.preventDefault();
      node.classList.remove('over');
      const key = drag.key;
      drag.key = null;
      const columns = ctx.engine.getState().grouping.columns;
      const dropped = ctx.engine.getState().columns.find((c) => c.key === key);
      if (key && !columns.includes(key) && (!dropped || canGroupColumn(dropped))) ctx.engine.setGrouping({ columns: [...columns, key] });
    });
  }

  public relabel(): void {
    this.#key = '';
  }

  public update(state: GridState<T>): void {
    const columns = state.grouping.columns;
    const key = `${columns.join('|')}|${state.columns.length}`;
    if (key === this.#key) return;
    this.#key = key;
    const { t, engine } = this.#ctx;
    const parts: Array<Node | string> = [];
    if (columns.length === 0) {
      const hint = el('span', 'hint');
      hint.textContent = t('groupPanelHint');
      parts.push(hint);
    }
    columns.forEach((colKey, i) => {
      const title = state.columns.find((c) => c.key === colKey)?.title ?? colKey;
      if (i > 0) parts.push('›');
      const chip = el('span', 'chip');
      chip.append(title);
      const remove = el('button', 'chipx', { type: 'button', 'aria-label': `${t('ungroup')}: ${title}` });
      remove.textContent = '×';
      remove.addEventListener('click', () => engine.setGrouping({ columns: engine.getState().grouping.columns.filter((k) => k !== colKey) }));
      chip.appendChild(remove);
      parts.push(chip);
    });
    this.el.replaceChildren(...parts);
  }
}
