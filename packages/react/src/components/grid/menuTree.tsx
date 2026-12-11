import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './icons.js';
import { portalHost } from './fullScreen.js';

/**
 * One entry of a menu. An entry with `items` opens a submenu. `key` names the entry so a
 * `contextMenuItems` or `columnMenuItems` callback can find, move or drop it.
 */
export type MenuEntry =
  | {
      kind?: 'item';
      /** Stable name. The built-in entries all have one. */
      key?: string;
      label: string;
      icon?: IconName;
      shortcut?: string;
      checked?: boolean;
      disabled?: boolean;
      danger?: boolean;
      /** Runs when the entry is chosen. Not needed for an entry with `items`. */
      onSelect?: () => void;
      /** Entries of a submenu */
      items?: MenuEntry[];
    }
  | { kind: 'separator'; key?: string };

const hasSub = (item: MenuEntry): boolean => item.kind !== 'separator' && Boolean(item.items && item.items.length > 0);

/** Drops separators that lead, trail or follow another separator, so removing entries leaves no stray lines. */
export function tidyEntries(items: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const item of items) {
    if (item.kind === 'separator' && (out.length === 0 || out[out.length - 1].kind === 'separator')) continue;
    out.push(item);
  }
  while (out.length > 0 && out[out.length - 1].kind === 'separator') out.pop();
  return out;
}

const isRtl = (el: Element | null): boolean => el?.closest('[dir]')?.getAttribute('dir') === 'rtl';

/** The focusable entries of one menu, not those of a submenu inside it */
function ownButtons(menu: HTMLElement | null): HTMLButtonElement[] {
  if (!menu) return [];
  return Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(
    (b) => b.closest('[role="menu"]') === menu
  );
}

interface LevelProps {
  items: MenuEntry[];
  onDone: () => void;
  allowShiftTab?: boolean;
  /** Set on a submenu: closes it and puts focus back on its parent entry */
  onCloseSelf?: () => void;
  id?: string;
  labelledBy?: string;
  focusOnMount?: boolean;
  className?: string;
}

function MenuLevel({ items, onDone, allowShiftTab, onCloseSelf, id, labelledBy, focusOnMount, className }: LevelProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const typed = useRef({ text: '', at: 0 });
  const parentButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState<{ index: number; focus: boolean } | null>(null);
  const baseId = useId();
  const shown = useMemo(() => tidyEntries(items), [items]);

  useEffect(() => {
    if (focusOnMount) ownButtons(ref.current)[0]?.focus();
    // Only on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closeSub = () => {
    if (!open) return;
    const button = parentButtons.current[open.index];
    setOpen(null);
    button?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // A key pressed in a submenu is that submenu's business
    if ((e.target as HTMLElement).closest('[role="menu"]') !== ref.current) return;
    if (e.key === 'Tab') {
      if (e.shiftKey && allowShiftTab && !onCloseSelf) return;
      e.preventDefault();
      onDone();
      return;
    }
    if (e.key === 'Escape') {
      if (onCloseSelf) {
        e.preventDefault();
        e.stopPropagation();
        onCloseSelf();
      } else if (open) {
        e.preventDefault();
        e.stopPropagation();
        closeSub();
      }
      return;
    }
    const rtl = isRtl(ref.current);
    const openKey = rtl ? 'ArrowLeft' : 'ArrowRight';
    const closeKey = rtl ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === closeKey && onCloseSelf) {
      e.preventDefault();
      onCloseSelf();
      return;
    }
    if (e.key === openKey) {
      const at = parentButtons.current.indexOf(e.target as HTMLButtonElement);
      if (at >= 0) {
        e.preventDefault();
        setOpen({ index: at, focus: true });
      }
      return;
    }
    const typeAhead = e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!typeAhead && e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const buttons = ownButtons(ref.current);
    if (buttons.length === 0) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (typeAhead) {
      const now = Date.now();
      const buf = typed.current;
      buf.text = now - buf.at > 600 ? e.key.toLowerCase() : buf.text + e.key.toLowerCase();
      buf.at = now;
      // A repeated single letter cycles, a longer prefix searches from the current item
      const from = buf.text.length === 1 ? idx + 1 : idx;
      for (let n = 0; n < buttons.length; n++) {
        const b = buttons[(from + n) % buttons.length];
        if (b.textContent?.trim().toLowerCase().startsWith(buf.text)) {
          b.focus();
          return;
        }
      }
      return;
    }
    let next: number;
    if (e.key === 'ArrowDown') next = (idx + 1) % buttons.length;
    else if (e.key === 'ArrowUp') next = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else next = buttons.length - 1;
    buttons[next].focus();
  };

  return (
    <div
      className={className ?? 'cg-menu'}
      role="menu"
      id={id}
      aria-labelledby={labelledBy}
      ref={ref}
      onKeyDown={onKeyDown}
    >
      {shown.map((item, i) => {
        if (item.kind === 'separator') return <div key={item.key ?? `sep-${i}`} className="cg-menu-sep" role="separator" />;
        const parent = hasSub(item);
        const isOpen = parent && open?.index === i;
        const body = (
          <button
            ref={parent ? (el) => void (parentButtons.current[i] = el) : undefined}
            id={parent ? `${baseId}-b${i}` : undefined}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={`cg-menu-item${item.danger ? ' cg-menu-item-danger' : ''}`}
            disabled={item.disabled}
            aria-haspopup={parent ? 'menu' : undefined}
            aria-expanded={parent ? isOpen : undefined}
            aria-controls={isOpen ? `${baseId}-s${i}` : undefined}
            onMouseEnter={() => {
              if (parent && !item.disabled) setOpen((o) => (o?.index === i ? o : { index: i, focus: false }));
              else setOpen(null);
            }}
            onClick={() => {
              if (parent) {
                setOpen({ index: i, focus: true });
                return;
              }
              item.onSelect?.();
              onDone();
            }}
          >
            <span className="cg-menu-icon">
              {item.checked ? <Icon name="check" /> : item.icon ? <Icon name={item.icon} /> : null}
            </span>
            <span className="cg-menu-label">{item.label}</span>
            {item.shortcut && <span className="cg-menu-shortcut">{item.shortcut}</span>}
            {parent && <Icon name="chevronRight" size={11} className="cg-menu-more" />}
          </button>
        );
        if (!parent) return <React.Fragment key={item.key ?? `${item.label}-${i}`}>{body}</React.Fragment>;
        return (
          <div key={item.key ?? `${item.label}-${i}`} role="none" className="cg-menu-parent">
            {body}
            {isOpen && (
              <Submenu
                id={`${baseId}-s${i}`}
                labelledBy={`${baseId}-b${i}`}
                anchorRef={{ current: parentButtons.current[i] }}
                items={item.items ?? []}
                focusOnMount={open?.focus ?? false}
                onDone={onDone}
                onCloseSelf={closeSub}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

interface SubmenuProps {
  id: string;
  labelledBy: string;
  anchorRef: { current: HTMLElement | null };
  items: MenuEntry[];
  focusOnMount: boolean;
  onDone: () => void;
  onCloseSelf: () => void;
}

/** A submenu beside its parent entry. It flips to the other side, and moves, to stay on screen. */
function Submenu({ id, labelledBy, anchorRef, items, focusOnMount, onDone, onCloseSelf }: SubmenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) return;
    const a = anchor.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const rtl = isRtl(anchor);
    const margin = 8;
    const room = window.innerWidth - margin;
    let left = rtl ? a.left - r.width : a.right;
    if (rtl ? left < margin : left + r.width > room) left = rtl ? a.right : a.left - r.width;
    left = Math.max(margin, Math.min(left, room - r.width));
    const top = Math.max(margin, Math.min(a.top - 6, window.innerHeight - margin - r.height));
    setPos({ left, top });
    // Placed once, when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Focus waits until the submenu is placed, as a hidden element cannot take focus
  useEffect(() => {
    if (pos && focusOnMount) ownButtons(ref.current?.querySelector<HTMLElement>('[role="menu"]') ?? null)[0]?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos !== null]);

  // Drawn beside the popover, not in it. The popover animates a transform as it opens, and that
  // would make it the frame of a fixed submenu and throw the placement off.
  const host = anchorRef.current?.closest('.cg-portal') ?? portalHost();
  return createPortal(
    <div
      ref={ref}
      className="cg-submenu"
      role="none"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
    >
      <MenuLevel items={items} onDone={onDone} onCloseSelf={onCloseSelf} id={id} labelledBy={labelledBy} className="cg-menu" />
    </div>,
    host
  );
}

export const MenuList: React.FC<{
  items: MenuEntry[];
  onDone: () => void;
  /** Let Shift+Tab leave the list, for a menu that has controls before it */
  allowShiftTab?: boolean;
}> = ({ items, onDone, allowShiftTab }) => (
  <MenuLevel items={items} onDone={onDone} allowShiftTab={allowShiftTab} focusOnMount />
);
