'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { attachTooltips, isCutOff } from '@cobalt-grid/dom/tooltips';
import { portalHost } from './portalHost.js';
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

export { isCutOff };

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
  const cancelLeave = useRef<() => void>(() => undefined);

  useEffect(() => {
    const root = host.rootRef.current;
    if (!active || !root) return;
    const c = attachTooltips(root, {
      id,
      options: () => optsRef.current,
      inTip: (node) => tipRef.current?.contains(node) ?? false,
      show: ({ text, kind, element, rect }) => {
        const h = hostRef.current;
        const key = kind === 'header' ? element.getAttribute('data-col-key') : null;
        const col = key !== null ? h.columns?.().find((x) => x.key === key) : undefined;
        const custom = col?.headerTooltipRenderer?.({ column: col as never, text, context: h.context });
        setShown({ text, kind, element, rect, custom });
      },
      hide: () => setShown(null),
    });
    hideNow.current = c.hide;
    cancelLeave.current = c.keep;
    return c.stop;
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
        onMouseEnter={() => cancelLeave.current()}
        onMouseLeave={() => hideNow.current()}
      >
        {shown.custom !== undefined ? shown.custom : o.render ? o.render({ text: shown.text, kind: shown.kind, element: shown.element }) : shown.text}
      </div>
    </div>,
    portalHost()
  );
}
