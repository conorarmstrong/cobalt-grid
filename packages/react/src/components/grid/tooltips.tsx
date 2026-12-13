'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { portalHost } from './fullScreen.js';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';

export interface TooltipOptions {
  /** Milliseconds the pointer rests on a cell or header before its tooltip shows. Default 400. */
  showDelay?: number;
  /** Milliseconds a tooltip stays up, then hides. Default `0`, which keeps it until the pointer leaves. */
  hideDelay?: number;
  /**
   * Show a tooltip only where the text is cut off, whatever text the tooltip would hold. By default a
   * tooltip also shows for text a column's `tooltip`, a header's `description` or a cell message supplies.
   */
  onlyWhenTruncated?: boolean;
  /** Replace the content of a tooltip. Gets its text and what it is for. */
  render?: (params: TooltipParams) => React.ReactNode;
}

export interface TooltipParams {
  text: string;
  kind: 'cell' | 'header';
  /** The cell or header element the tooltip belongs to */
  element: HTMLElement;
}

interface Shown {
  text: string;
  kind: 'cell' | 'header';
  element: HTMLElement;
  rect: DOMRect;
  custom?: React.ReactNode;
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

export interface TooltipHost {
  rootRef: React.RefObject<HTMLElement | null>;
  themeClass: string;
  themeStyle?: React.CSSProperties;
  dir: 'ltr' | 'rtl';
  /** The columns that show, to find a `headerTooltipRenderer` */
  columns?: () => ReadonlyArray<{ key: string; headerTooltipRenderer?: (params: { column: never; text: string; context?: unknown }) => React.ReactNode }>;
  context?: unknown;
}

/**
 * Tooltips the grid draws itself, in place of the browser's. One set of listeners on the root serves every
 * cell, so nothing is added per cell. It is a separate part, loaded when `tooltips` is set.
 */
export function Tooltips({ options, host }: { options: boolean | TooltipOptions; host: TooltipHost }): React.ReactNode {
  const opts: TooltipOptions | null = options ? (options === true ? {} : options) : null;
  const optsRef = useRef(opts);
  const hostRef = useRef(host);
  hostRef.current = host;
  optsRef.current = opts;
  const active = opts !== null;
  const [shown, setShown] = useState<Shown | null>(null);
  const id = useId();
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const hideNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    const root = host.rootRef.current;
    if (!active || !root) return;
    let target: HTMLElement | null = null;
    let stashed: string | null = null;
    // The element's own `aria-describedby`, put back when the tooltip goes
    let describedBy: string | null | undefined;
    let showTimer: ReturnType<typeof setTimeout> | undefined;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;

    const hide = () => {
      clearTimeout(showTimer);
      clearTimeout(hideTimer);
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
      setShown(null);
    };
    hideNow.current = hide;

    const onOver = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>(TARGET) : null;
      if (el === target || !el || !root.contains(el)) return;
      if (target) hide();
      const o = optsRef.current ?? {};
      const title = el.getAttribute('title');
      const cut = isCutOff(el);
      const kind = el.classList.contains('cg-header-cell') ? 'header' : 'cell';
      // The browser's own tooltip is held back while ours is in charge
      if (title !== null) {
        stashed = title;
        el.removeAttribute('title');
      }
      target = el;
      const text = o.onlyWhenTruncated ? (cut ? title || textOf(el) : '') : title || (cut ? textOf(el) : '');
      if (!text) return;
      const key = kind === 'header' ? el.getAttribute('data-col-key') : null;
      showTimer = setTimeout(() => {
        const h = hostRef.current;
        const col = key !== null ? h.columns?.().find((c) => c.key === key) : undefined;
        const custom = col?.headerTooltipRenderer?.({ column: col as never, text, context: h.context });
        setShown({ text, kind, element: el, rect: el.getBoundingClientRect(), custom });
        describedBy = el.getAttribute('aria-describedby');
        el.setAttribute('aria-describedby', describedBy ? `${describedBy} ${id}` : id);
        if (o.hideDelay) hideTimer = setTimeout(hide, o.hideDelay);
      }, o.showDelay ?? 400);
    };
    const onOut = (e: MouseEvent) => {
      if (!target) return;
      const to = e.relatedTarget;
      if (to instanceof Node && (target.contains(to) || tipRef.current?.contains(to))) return;
      hide();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && target) hide();
    };
    root.addEventListener('mouseover', onOver);
    root.addEventListener('mouseout', onOut);
    root.addEventListener('mousedown', hide);
    root.addEventListener('scroll', hide, true);
    // On the document: the pointer may rest on a cell while focus is elsewhere
    document.addEventListener('keydown', onKey, true);
    return () => {
      root.removeEventListener('mouseover', onOver);
      root.removeEventListener('mouseout', onOut);
      root.removeEventListener('mousedown', hide);
      root.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', onKey, true);
      hide();
    };
  }, [active, host.rootRef, id]);

  // Placed under the cell, then moved to stay in the window
  useIsomorphicLayoutEffect(() => {
    const tip = tipRef.current;
    if (!shown || !tip) {
      setPos(null);
      return;
    }
    const r = tip.getBoundingClientRect();
    const margin = 8;
    const a = shown.rect;
    let left = host.dir === 'rtl' ? a.right - r.width : a.left;
    let top = a.bottom + 4;
    if (top + r.height > window.innerHeight - margin) top = Math.max(margin, a.top - r.height - 4);
    left = Math.max(margin, Math.min(left, window.innerWidth - margin - r.width));
    setPos({ left, top });
  }, [shown, host.dir]);

  if (!active || !shown || typeof document === 'undefined') return null;
  const o = opts ?? {};
  return createPortal(
    <div className={`cg-vars cg-portal ${host.themeClass}`} style={host.themeStyle} dir={host.dir}>
      <div
        ref={tipRef}
        id={id}
        role="tooltip"
        className="cg-tooltip"
        style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
        onMouseLeave={() => hideNow.current()}
      >
        {shown.custom !== undefined ? shown.custom : o.render ? o.render({ text: shown.text, kind: shown.kind, element: shown.element }) : shown.text}
      </div>
    </div>,
    portalHost()
  );
}
