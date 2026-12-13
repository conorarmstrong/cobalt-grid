import type { GridState } from '@cobalt-grid/core';
import type { GridContext } from './context.js';
import { el } from './dom.js';

const PAGE_SIZES = [25, 50, 100, 250, 500];

export function button(className: string, label: string, onClick: (e: MouseEvent) => void, text?: string): HTMLButtonElement {
  const b = el('button', className, { type: 'button', 'aria-label': label, title: label });
  b.textContent = text ?? label;
  b.addEventListener('click', onClick);
  return b;
}

/** Pagination controls: first, previous, next, last, a page label and a page size select. */
export class Pager<T extends Record<string, unknown>> {
  public readonly el: HTMLElement;
  #first: HTMLButtonElement;
  #prev: HTMLButtonElement;
  #next: HTMLButtonElement;
  #last: HTMLButtonElement;
  #label = el('span', undefined, { 'aria-live': 'polite' });
  #size = el('select');
  #sizeLabel = el('span');

  #ctx: GridContext<T>;

  /** `host` is the empty hidden bar the element drew first, which this takes over */
  constructor(ctx: GridContext<T>, host?: HTMLElement) {
    this.#ctx = ctx;
    this.el = host ?? el('div', 'pager');
    const { engine, t } = ctx;
    this.el.setAttribute('role', 'navigation');
    this.el.setAttribute('aria-label', t('page'));
    this.el.hidden = true;
    const go = (to: (s: GridState<T>) => number) => () => engine.setPageIndex(to(engine.getState()));
    this.#first = button('btn', t('firstPage'), go(() => 0), '«');
    this.#prev = button('btn', t('prevPage'), go((s) => s.pagination.pageIndex - 1), '‹');
    this.#next = button('btn', t('nextPage'), go((s) => s.pagination.pageIndex + 1), '›');
    this.#last = button('btn', t('lastPage'), go((s) => s.pageCount - 1), '»');
    this.#size.setAttribute('aria-label', t('pageSize'));
    this.#size.addEventListener('change', () => engine.setPageSize(Number(this.#size.value)));
    const sizes = el('div', 'grp');
    sizes.append(this.#sizeLabel, this.#size);
    const nav = el('div', 'grp');
    nav.append(this.#first, this.#prev, this.#label, this.#next, this.#last);
    this.el.append(sizes, nav);
  }

  /** Re-applies translated text. Call after `localeText` changes. */
  public relabel(): void {
    const { t } = this.#ctx;
    this.el.setAttribute('aria-label', t('page'));
    for (const [b, key] of [
      [this.#first, 'firstPage'],
      [this.#prev, 'prevPage'],
      [this.#next, 'nextPage'],
      [this.#last, 'lastPage'],
    ] as const) {
      b.setAttribute('aria-label', t(key));
      b.title = t(key);
    }
    this.#size.setAttribute('aria-label', t('pageSize'));
  }

  public update(state: GridState<T>): void {
    const { pagination, pageCount } = state;
    this.el.hidden = !pagination.enabled;
    if (!pagination.enabled) return;
    const { t } = this.#ctx;
    const index = pagination.pageIndex;
    this.#first.disabled = this.#prev.disabled = index <= 0;
    this.#next.disabled = this.#last.disabled = index >= pageCount - 1;
    this.#label.textContent = `${t('page')} ${this.#ctx.num(index + 1)} ${t('of')} ${this.#ctx.num(Math.max(1, pageCount))}`;
    this.#sizeLabel.textContent = t('pageSize');
    const sizes = PAGE_SIZES.includes(pagination.pageSize) ? PAGE_SIZES : [...PAGE_SIZES, pagination.pageSize].sort((a, b) => a - b);
    if (this.#size.options.length !== sizes.length || Array.from(this.#size.options).some((o, i) => o.value !== String(sizes[i]) || o.textContent !== this.#ctx.num(sizes[i]))) {
      this.#size.replaceChildren(
        ...sizes.map((n) => {
          const o = el('option');
          o.value = String(n);
          o.textContent = this.#ctx.num(n);
          return o;
        })
      );
    }
    this.#size.value = String(pagination.pageSize);
  }
}
