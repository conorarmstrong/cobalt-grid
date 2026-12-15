// The behaviour of the tooltips the grid draws, apart from how they are drawn. The React grid and the custom element share it: each gives
// it a root to listen on and says how to show and hide a tooltip.

export interface TooltipBehaviour {
  /** Milliseconds the pointer rests on a cell or header before its tooltip shows. Default 400. */
  showDelay?: number;
  /** Milliseconds a tooltip stays up, then hides. Default `0`, which keeps it until the pointer leaves. */
  hideDelay?: number;
  /** Show a tooltip only where the text is cut off, whatever text the tooltip would hold. */
  onlyWhenTruncated?: boolean;
}

export interface TooltipTarget {
  text: string;
  kind: 'cell' | 'header';
  /** The cell or header element the tooltip belongs to */
  element: HTMLElement;
  rect: DOMRect;
}

export interface TooltipHooks {
  /** Read at each use, so a change of the options is seen. Null stops tooltips showing. */
  options(): TooltipBehaviour | null;
  /** The id the tooltip has, which the cell or header names in `aria-describedby` while it shows */
  id: string;
  /** Draws the tooltip. Return false when there is nothing to draw, and the cell is not described. */
  show(target: TooltipTarget): boolean | void;
  hide(): void;
  /** True for a node inside the tooltip, so the pointer may move onto it */
  inTip(node: Node): boolean;
  /** Text for a target that has none of its own, when it does not have to be cut off */
  fallback?(element: HTMLElement, kind: 'cell' | 'header'): string | undefined;
}

export interface TooltipController {
  /** Hides the tooltip now */
  hide(): void;
  /** Keeps a tooltip that is about to hide because the pointer left the cell. Call it when the pointer enters the tooltip. */
  keep(): void;
  stop(): void;
}

const TARGET = '.cg-cell, .cg-header-cell';

/** True when an element, or one of its children, holds more than it shows. */
export function isCutOff(el: HTMLElement): boolean {
  if (el.scrollWidth > el.clientWidth + 1) return true;
  for (const child of Array.from(el.children)) {
    if (child instanceof HTMLElement && child.scrollWidth > child.clientWidth + 1) return true;
  }
  return false;
}

function textOf(el: HTMLElement): string {
  const own = el.querySelector<HTMLElement>('.cg-cell-text');
  return (own ?? el).textContent?.trim() ?? '';
}

/**
 * One set of listeners on the root serves every cell and header. The tooltip shows on hover and for the cell or header the grid names in
 * `aria-activedescendant`, closes on Escape without moving the focus, and stays while the pointer is on it. The browser's own tooltip is held
 * back while this one is in charge, and put back after.
 */
export function attachTooltips(root: HTMLElement, hooks: TooltipHooks): TooltipController {
  let target: HTMLElement | null = null;
  let stashed: string | null = null;
  // The element's own `aria-describedby`, put back when the tooltip goes
  let describedBy: string | null | undefined;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  // The cell Escape put away, which stays away until the pointer or the focus has left it
  let dismissed: HTMLElement | null = null;
  // True while the tooltip is up because a cell has the focus, so it goes when the focus leaves
  let viaFocus = false;
  let visible = false;
  // A short pause on leaving, so the pointer can cross the gap to the tooltip
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    clearTimeout(leaveTimer);
    if (target) {
      if (describedBy !== undefined) {
        if (describedBy === null) target.removeAttribute('aria-describedby');
        else target.setAttribute('aria-describedby', describedBy);
      }
      if (stashed !== null) target.setAttribute('title', stashed);
    }
    target = null;
    stashed = null;
    describedBy = undefined;
    viaFocus = false;
    visible = false;
    hooks.hide();
  };

  const begin = (el: HTMLElement, focus: boolean) => {
    if (el === target) return;
    if (el !== dismissed) dismissed = null;
    else return;
    if (target) hide();
    const o = hooks.options() ?? {};
    const title = el.getAttribute('title');
    const cut = isCutOff(el);
    const kind = el.classList.contains('cg-header-cell') ? 'header' : 'cell';
    // The browser's own tooltip is held back while ours is in charge
    if (title !== null) {
      stashed = title;
      el.removeAttribute('title');
    }
    target = el;
    viaFocus = focus;
    let text = o.onlyWhenTruncated ? (cut ? title || textOf(el) : '') : title || (cut ? textOf(el) : '');
    if (!text && !o.onlyWhenTruncated) text = hooks.fallback?.(el, kind) ?? '';
    if (!text) return;
    showTimer = setTimeout(() => {
      if (hooks.show({ text, kind, element: el, rect: el.getBoundingClientRect() }) === false) return;
      visible = true;
      describedBy = el.getAttribute('aria-describedby');
      el.setAttribute('aria-describedby', describedBy ? `${describedBy} ${hooks.id}` : hooks.id);
      if (o.hideDelay) hideTimer = setTimeout(hide, o.hideDelay);
    }, o.showDelay ?? 400);
  };
  const onOver = (e: MouseEvent) => {
    clearTimeout(leaveTimer);
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>(TARGET) : null;
    if (el === target || !el || !root.contains(el)) return;
    begin(el, false);
  };
  const onOut = (e: MouseEvent) => {
    const to = e.relatedTarget;
    if (!target) {
      // The pointer left the cell Escape put away
      if (dismissed && !(to instanceof Node && dismissed.contains(to))) dismissed = null;
      return;
    }
    if (to instanceof Node && (target.contains(to) || hooks.inTip(to))) return;
    // Focus keeps its tooltip while the pointer passes over
    if (viaFocus) return;
    if (!visible) hide();
    else leaveTimer = setTimeout(hide, 120);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !target) return;
    // Put away without moving the focus, and not shown again for this cell until the pointer or the focus has left it
    dismissed = target;
    hide();
  };
  // The cell with the keyboard focus is the one the grid names in `aria-activedescendant`, so that is the one to describe
  const onFocusMove = () => {
    const scope = root.getRootNode() as Document | ShadowRoot;
    const active = scope.activeElement;
    if (!(active instanceof Element) || !root.contains(active)) {
      if (viaFocus) hide();
      return;
    }
    const ref = active.getAttribute('aria-activedescendant');
    const node = ref ? scope.getElementById(ref) : null;
    const el = node ? node.closest<HTMLElement>(TARGET) : null;
    if (!el || !root.contains(el)) {
      if (viaFocus) hide();
      return;
    }
    begin(el, true);
  };
  const onFocusOut = (e: FocusEvent) => {
    if (viaFocus && !(e.relatedTarget instanceof Node && root.contains(e.relatedTarget))) hide();
  };
  // The grid may name the same id for every active cell, so it is the active class that moves from one cell to the next
  const FOCUS_CLASS = /(^|\s)(cg-cell-active|cg-header-focused)(\s|$)/;
  const watcher =
    typeof MutationObserver === 'undefined'
      ? null
      : new MutationObserver((records) => {
          if (records.some((m) => m.attributeName !== 'class' || FOCUS_CLASS.test(m.oldValue ?? '') !== FOCUS_CLASS.test((m.target as Element).getAttribute('class') ?? ''))) onFocusMove();
        });
  watcher?.observe(root, { attributes: true, attributeFilter: ['aria-activedescendant', 'class'], attributeOldValue: true, subtree: true });
  root.addEventListener('focusin', onFocusMove);
  root.addEventListener('focusout', onFocusOut);
  root.addEventListener('mouseover', onOver);
  root.addEventListener('mouseout', onOut);
  root.addEventListener('mousedown', hide);
  root.addEventListener('scroll', hide, true);
  // On the document: the pointer may rest on a cell while focus is elsewhere
  document.addEventListener('keydown', onKey, true);
  return {
    hide,
    keep: () => clearTimeout(leaveTimer),
    stop() {
      watcher?.disconnect();
      root.removeEventListener('focusin', onFocusMove);
      root.removeEventListener('focusout', onFocusOut);
      root.removeEventListener('mouseover', onOver);
      root.removeEventListener('mouseout', onOut);
      root.removeEventListener('mousedown', hide);
      root.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', onKey, true);
      hide();
    },
  };
}
