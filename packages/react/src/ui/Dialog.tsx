import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { themeClassFor, type CobaltGridThemeSetting } from '../components/autoTheme.js';
import { portalHost } from '../components/grid/fullScreen.js';

export interface DialogProps {
  /** Shown or not. The dialog is not in the page while it is false. */
  open: boolean;
  /** Called on Escape and on a press on the backdrop. Set `open` to false in it. */
  onClose: () => void;
  /** The heading, which also names the dialog for screen readers. */
  title?: React.ReactNode;
  /** The grid theme to dress the dialog in. Default `'obsidian'`. */
  theme?: CobaltGridThemeSetting;
  /** Buttons at the foot of the dialog. */
  footer?: React.ReactNode;
  /** Text direction. Default `'ltr'`. */
  dir?: 'ltr' | 'rtl';
  /** Keep a press on the backdrop from closing it. Escape still does. */
  disableBackdropClose?: boolean;
  /** Accessible name when there is no `title`. */
  label?: string;
  children?: React.ReactNode;
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * A modal dialog in the grid's look. It sits in a portal over a backdrop, takes focus when it opens, keeps Tab inside
 * it, closes on Escape and gives focus back to what had it before.
 */
export function Dialog({ open, onClose, title, theme = 'obsidian', footer, dir = 'ltr', disableBackdropClose, label, children }: DialogProps) {
  const box = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = box.current;
    (el?.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ?? el?.querySelector<HTMLElement>(FOCUSABLE) ?? el)?.focus({ preventScroll: true });
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeRef.current();
      return;
    }
    if (e.key !== 'Tab') return;
    const stops = Array.from(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (stops.length === 0) {
      e.preventDefault();
      return;
    }
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === box.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div className={`cg-vars cg-portal ${themeClassFor(theme)}`} dir={dir}>
      <div
        className="cg-dialog-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !disableBackdropClose) onClose();
        }}
      >
        <div
          ref={box}
          className="cg-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby={title !== undefined ? `${id}-title` : undefined}
          aria-label={title === undefined ? label : undefined}
          tabIndex={-1}
          onKeyDown={onKeyDown}
        >
          {title !== undefined && (
            <div className="cg-dialog-title" id={`${id}-title`}>
              {title}
            </div>
          )}
          <div className="cg-dialog-body">{children}</div>
          {footer !== undefined && <div className="cg-dialog-footer">{footer}</div>}
        </div>
      </div>
    </div>,
    portalHost()
  );
}
