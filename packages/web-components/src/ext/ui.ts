import type { PartCx } from './host.js';

// A small popup for the lazy parts: a box in the popups layer, put under a point or an element, kept inside the window, and closed by Escape
// or a press outside it. Menus, the note editor and the pop-ups of `popups` use it.

export const POP_CSS = `
.cg-popups{position:absolute;inset:0;pointer-events:none;z-index:9000}
.cg-pop{position:absolute;pointer-events:auto;min-width:160px;max-width:min(360px,calc(100vw - 16px));max-height:min(480px,calc(100vh - 16px));overflow:auto;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:10px;box-shadow:var(--cg-shadow);font-size:12.5px;padding:6px}
.cg-pop[role=menu]{padding:4px 0}
.cg-pop .cg-item{display:block;width:100%;text-align:start;padding:6px 14px;background:none;border:0;cursor:pointer;color:inherit;font:inherit}
.cg-pop .cg-item:hover,.cg-pop .cg-item:focus-visible{background:var(--cg-surface-hover,rgba(127,127,127,.18));outline:none}
.cg-pop .cg-item[aria-disabled=true]{opacity:.45;cursor:default}
.cg-pop .cg-sep{height:1px;margin:4px 0;background:var(--cg-border)}
.cg-pop textarea{display:block;width:260px;max-width:100%;min-height:70px;resize:vertical;font:inherit;color:inherit;background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:6px;padding:6px}
.cg-pop .cg-row{display:flex;gap:6px;justify-content:flex-end;margin-top:6px}
.cg-pop-tip{pointer-events:none}
`;

export interface PopOptions {
  /** A point in client coordinates, or the element to sit under */
  at: { x: number; y: number } | Element;
  label: string;
  content: Node;
  role?: 'dialog' | 'menu' | 'tooltip';
  /** Give focus to the first control. Default true, except for a tooltip. */
  focus?: boolean;
  /** Close on a press outside. Default true. */
  outside?: boolean;
  onClose?: () => void;
}

export interface Pop {
  readonly el: HTMLElement;
  close(): void;
}

const cssAdded = new WeakSet<object>();

/** Opens a popup in the popups layer. The layer is made once for the part, and goes with it. */
export function openPop(cx: PartCx, layer: HTMLElement, o: PopOptions): Pop {
  if (!cssAdded.has(cx.root)) {
    cssAdded.add(cx.root);
    cx.css(POP_CSS);
  }
  const role = o.role ?? 'dialog';
  const pop = document.createElement('div');
  pop.className = role === 'tooltip' ? 'cg-pop cg-pop-tip' : 'cg-pop';
  pop.setAttribute('role', role);
  pop.setAttribute('aria-label', o.label);
  if (role !== 'tooltip') pop.tabIndex = -1;
  pop.dir = cx.ctx.isRtl() ? 'rtl' : 'ltr';
  pop.style.visibility = 'hidden';
  pop.append(o.content);
  layer.append(pop);

  const base = layer.getBoundingClientRect();
  const size = pop.getBoundingClientRect();
  const margin = 8;
  const rtl = cx.ctx.isRtl();
  let x: number;
  let y: number;
  if (o.at instanceof Element) {
    const r = o.at.getBoundingClientRect();
    x = rtl ? r.right : r.left;
    y = r.bottom + 2;
  } else {
    ({ x, y } = o.at);
  }
  const wanted = rtl ? x - size.width : x;
  const left = Math.max(margin, Math.min(wanted, (window.innerWidth || 1024) - size.width - margin));
  const top = Math.max(margin, Math.min(y, (window.innerHeight || 768) - size.height - margin));
  pop.style.left = `${left - base.left}px`;
  pop.style.top = `${top - base.top}px`;
  pop.style.visibility = 'visible';

  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    document.removeEventListener('pointerdown', onDown, true);
    pop.remove();
    o.onClose?.();
  };
  const onDown = (e: Event): void => {
    if (o.outside !== false && !e.composedPath().includes(pop)) close();
  };
  document.addEventListener('pointerdown', onDown, true);
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      cx.ctx.focusGrid();
      return;
    }
    if (role !== 'menu' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    const items = Array.from(pop.querySelectorAll<HTMLElement>('.cg-item:not([aria-disabled=true])'));
    const at = items.indexOf(cx.root.activeElement as HTMLElement);
    e.preventDefault();
    items[e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length]?.focus();
  });
  if (o.focus ?? role !== 'tooltip') (pop.querySelector<HTMLElement>('.cg-item, textarea, input, button') ?? pop).focus();
  return { el: pop, close };
}

export interface ListEntry {
  label: string;
  disabled?: boolean;
  /** A line above this entry */
  separator?: boolean;
  onSelect(): void;
}

/** The entries of a menu, as buttons. Choosing one calls `done` first. */
export function menuList(entries: ListEntry[], done: () => void): HTMLElement {
  const box = document.createElement('div');
  for (const e of entries) {
    if (e.separator) {
      const sep = document.createElement('div');
      sep.className = 'cg-sep';
      sep.setAttribute('role', 'separator');
      box.append(sep);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cg-item';
    b.setAttribute('role', 'menuitem');
    if (e.disabled) b.setAttribute('aria-disabled', 'true');
    b.textContent = e.label;
    b.addEventListener('click', () => {
      if (e.disabled) return;
      done();
      e.onSelect();
    });
    box.append(b);
  }
  return box;
}
